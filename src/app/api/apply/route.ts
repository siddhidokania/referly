import { NextResponse } from "next/server";
import { z } from "zod";
import { getUser } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { findContact, hunterEnabled, type Contact } from "@/lib/contacts";
import { writeReferralEmail } from "@/lib/ai";
import { getUsage } from "@/lib/billing";
import { sendApplication } from "@/lib/apply";
import type { Job, Profile } from "@/lib/types";

export const maxDuration = 60;

const Body = z.object({
  jobId: z.string().uuid(),
  autoSend: z.boolean().default(true),
  // Typed by the user when Hunter isn't set up or couldn't find anyone.
  contactEmail: z.string().trim().email().max(200).optional(),
  contactName: z.string().trim().max(120).optional(),
  contactPosition: z.string().trim().max(120).optional(),
});

/**
 * One-click apply: find a person at the company, write a referral email,
 * and (unless the user wants to review first) send it from their Gmail.
 */
export async function POST(req: Request) {
  const { supabase, user } = await getUser();
  if (!user) return NextResponse.json({ error: "Not signed in" }, { status: 401 });

  const input = Body.safeParse(await req.json());
  if (!input.success) return NextResponse.json({ error: "Bad request" }, { status: 400 });
  const { jobId, autoSend, contactEmail, contactName, contactPosition } = input.data;

  const [{ data: job }, { data: profile }, usage] = await Promise.all([
    supabase.from("jobs").select("*").eq("id", jobId).single<Job>(),
    supabase.from("profiles").select("*").eq("id", user.id).single<Profile>(),
    getUsage(supabase, user.id),
  ]);
  if (!job) return NextResponse.json({ error: "Job not found" }, { status: 404 });
  if (!profile?.parsed) return NextResponse.json({ error: "Upload your resume first." }, { status: 400 });
  if (autoSend && !usage.canSend) return NextResponse.json({ error: usage.reason, code: "limit" }, { status: 402 });

  const { data: existing } = await supabase
    .from("applications")
    .select("id, status")
    .eq("job_id", jobId)
    .in("status", ["sent", "draft"])
    .maybeSingle();
  if (existing?.status === "sent") {
    return NextResponse.json({ error: "You already sent a referral request for this job." }, { status: 409 });
  }

  try {
    let contact: Contact | null = null;
    if (contactEmail) {
      const [first, ...rest] = (contactName ?? "").split(/\s+/).filter(Boolean);
      contact = {
        email: contactEmail,
        first_name: first ?? null,
        last_name: rest.join(" ") || null,
        position: contactPosition || null,
        confidence: 100,
      };
    } else {
      contact = await findContact(job.company, job.company_domain, job.title);
    }
    if (!contact) {
      return NextResponse.json(
        {
          error: hunterEnabled()
            ? `We couldn't find a verified email for someone at ${job.company}. Add one yourself to continue.`
            : `Add the email of someone at ${job.company} to ask for a referral.`,
          code: "need_contact",
        },
        { status: 404 },
      );
    }

    const email = await writeReferralEmail({
      profile,
      job,
      contact: { first_name: contact.first_name, position: contact.position },
    });

    const admin = createAdminClient();
    const row = {
      user_id: user.id,
      job_id: job.id,
      job_title: job.title,
      company: job.company,
      apply_url: job.apply_url,
      contact_name: [contact.first_name, contact.last_name].filter(Boolean).join(" ") || null,
      contact_email: contact.email,
      contact_position: contact.position,
      subject: email.subject,
      body: email.body,
      status: "draft",
    };
    const { data: application, error } = existing
      ? await admin.from("applications").update(row).eq("id", existing.id).select().single()
      : await admin.from("applications").insert(row).select().single();
    if (error) throw error;

    if (!autoSend) return NextResponse.json({ application });

    const result = await sendApplication({
      userId: user.id,
      applicationId: application.id,
      fromName: profile.full_name || "",
      to: contact.email,
      subject: email.subject,
      body: email.body,
    });
    if (!result.ok) return NextResponse.json({ error: result.error, application: result.application }, { status: 502 });
    return NextResponse.json({ application: result.application });
  } catch (e) {
    console.error(e);
    return NextResponse.json({ error: e instanceof Error ? e.message : "Something went wrong" }, { status: 500 });
  }
}
