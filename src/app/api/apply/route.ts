import { NextResponse } from "next/server";
import { getProfile } from "@/lib/profile";
import { errorMessage } from "@/lib/errors";
import { z } from "zod";
import { getUser } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { findContact, hunterEnabled, type Contact } from "@/lib/contacts";
import { freeFinderEnabled } from "@/lib/referrer";
import { resolveEmployer } from "@/lib/employer";
import { isApplyEmailOk } from "@/lib/jobs/emails";
import { writeApplicationEmail, writeReferralEmail } from "@/lib/ai";
import { getUsage } from "@/lib/billing";
import { loadResumeAttachment, resumeSignedLink, sendApplication } from "@/lib/apply";
import { findGoogleFormUrl, handleApplicationForm, type FormResult } from "@/lib/forms";
import type { Job } from "@/lib/types";

export const maxDuration = 60;

const Body = z.object({
  jobId: z.string().uuid(),
  autoSend: z.boolean().default(true),
  // Typed by the user when no one could be found automatically.
  contactEmail: z.string().trim().email().max(200).optional(),
  contactName: z.string().trim().max(120).optional(),
  contactPosition: z.string().trim().max(120).optional(),
});

/**
 * One-click apply. In parallel:
 *  - if the job post asks for resumes by email, email the application straight to that
 *    address from the user's Gmail with the resume attached;
 *  - otherwise find a person at the company, write a referral email for this job and resume,
 *    and send it from the user's Gmail with the resume attached (unless they turned on review);
 *  - fill the job's Google Form if it has one, or flag the application page as "needs your click".
 */
export async function POST(req: Request) {
  const { supabase, user } = await getUser();
  if (!user) return NextResponse.json({ error: "Not signed in" }, { status: 401 });

  const input = Body.safeParse(await req.json());
  if (!input.success) return NextResponse.json({ error: "Bad request" }, { status: 400 });
  const { jobId, autoSend, contactEmail, contactName, contactPosition } = input.data;

  const [{ data: listed }, { data: profile }, usage] = await Promise.all([
    supabase.from("jobs").select("*").eq("id", jobId).single<Job>().then((r) => ({ data: r.data })),
    getProfile(user.id).then((data) => ({ data })),
    getUsage(supabase, user.id),
  ]);
  if (!listed) return NextResponse.json({ error: "Job not found" }, { status: 404 });

  // Job sites and blogs repost other companies' jobs under their own name. Work with the
  // real employer, and never contact the blog (its apply link, domain or contact@ address).
  const employer = resolveEmployer(listed);
  const social = listed.source === "linkedin_post" || listed.source === "x_post";
  const job: Job = {
    ...listed,
    company: employer.name,
    company_domain: employer.reposted ? null : listed.company_domain,
    apply_url: listed.apply_url,
    apply_email:
      listed.apply_email && isApplyEmailOk(listed.apply_email, employer.name, !social) ? listed.apply_email : null,
  };
  const findFor = employer.reposted ? { ...job, apply_url: null } : job;
  if (!profile?.parsed) return NextResponse.json({ error: "Upload your resume first." }, { status: 400 });
  if (autoSend && !usage.canSend) return NextResponse.json({ error: usage.reason, code: "limit" }, { status: 402 });

  const { data: existing } = await supabase
    .from("applications")
    .select("id, status, form_status, created_at")
    .eq("job_id", jobId)
    .in("status", ["sent", "draft", "failed", "working"])
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (existing?.status === "sent") {
    return NextResponse.json({ error: "You already applied to this job." }, { status: 409 });
  }
  if (existing?.status === "working" && Date.now() - new Date(existing.created_at).getTime() < 3 * 60_000) {
    return NextResponse.json({ error: "Already applying to this job. Give it a moment." }, { status: 409 });
  }

  type Stage = "finding" | "writing" | "sending";
  type Result = { status: number; body: Record<string, unknown> };
  const run = async (emit: (stage: Stage, extra?: Record<string, unknown>) => void): Promise<Result> => {
  const admin = createAdminClient();
  let appId: string | null = existing?.id ?? null;
  try {
    // Show the job under "In progress" on the Applications page straight away.
    const placeholder = {
      user_id: user.id,
      job_id: job.id,
      job_title: job.title,
      company: job.company,
      apply_url: job.apply_url,
      status: "working",
      error: null,
    };
    if (appId) {
      await admin.from("applications").update(placeholder).eq("id", appId);
    } else {
      const { data: created, error: createError } = await admin.from("applications").insert(placeholder).select("id").single();
      if (createError) throw createError;
      appId = created.id as string;
    }
    emit(job.apply_email && !contactEmail ? "writing" : "finding");
    // The post itself names where to send the resume: apply there, like a person would.
    const direct = !contactEmail && job.apply_email ? postContact(job.apply_email, job.poster_name ?? null) : null;

    // When the email is the application, only a Google Form in the post still needs filling;
    // the post's own page (LinkedIn, X) is not an application page.
    const formJob = direct ? { ...job, apply_url: findGoogleFormUrl(job) } : job;
    const formStep: Promise<FormResult | null> = existing?.form_status
      ? Promise.resolve(null) // already handled on an earlier try
      : resumeSignedLink(profile.resume_path).then((link) => handleApplicationForm(formJob, profile, link));
    const contactStep: Promise<Contact | null> = contactEmail
      ? Promise.resolve(manualContact(contactEmail, contactName, contactPosition))
      : direct
        ? Promise.resolve(direct)
        : employer.reposted && !employer.resolved
          ? Promise.resolve(null)
          : findContact(findFor);

    const [found, form, attachment] = await Promise.all([
      contactStep,
      formStep,
      loadResumeAttachment(profile.resume_path, profile.full_name),
    ]);
    // A guessed personal address (not confirmed by an email check) is never sent automatically.
    // The user sees who we found and the guess, and can confirm or correct it.
    const unverified = found && found.guessed && !found.inbox ? found : null;
    const contact = unverified ? null : found;

    if (contact) emit("writing", { contact: contact.first_name ? [contact.first_name, contact.last_name].filter(Boolean).join(" ") : contact.email });
    const emailInput = contact
      ? {
          profile,
          job,
          contact: { first_name: contact.first_name, position: contact.position },
          resumeAttached: Boolean(attachment),
        }
      : null;
    const email = emailInput
      ? contact?.source === "job_post" || contact?.inbox
        ? await writeApplicationEmail(emailInput)
        : await writeReferralEmail(emailInput)
      : null;

    const row = {
      user_id: user.id,
      job_id: job.id,
      job_title: job.title,
      company: job.company,
      apply_url: job.apply_url,
      contact_name: contact ? [contact.first_name, contact.last_name].filter(Boolean).join(" ") || null : null,
      contact_email: contact?.email ?? null,
      contact_position: contact?.position ?? null,
      contact_linkedin: contact?.linkedin_url ?? null,
      contact_source: contact?.source ?? null,
      email_guessed: Boolean(contact?.guessed),
      subject: email?.subject ?? null,
      body: email?.body ?? null,
      status: "draft",
      error: null,
      ...(form ? { form_status: form.status, form_url: form.url, form_note: form.note, action_done: form.status !== "needs_click" } : {}),
    };
    const { data: application, error } = await admin.from("applications").update(row).eq("id", appId).select().single();
    if (error) throw error;

    if (!contact || !email) {
      return {
        status: 404,
        body: {
          suggestion: unverified
            ? {
                email: unverified.email,
                name: [unverified.first_name, unverified.last_name].filter(Boolean).join(" "),
                position: unverified.position,
                linkedin: unverified.linkedin_url ?? null,
              }
            : null,
          error: employer.reposted && !employer.resolved && !unverified
            ? `This job was posted by ${employer.via}, a job site, and we couldn't tell which company is hiring. Open the job to see the employer, then add someone's email there.`
            : unverified
            ? `We found ${[unverified.first_name, unverified.last_name].filter(Boolean).join(" ")}${unverified.position ? ` (${unverified.position})` : ""} at ${job.company}, but their email is only a guess and couldn't be confirmed, so it wasn't sent. Check it below (their LinkedIn is linked), or add an email check key (see README) so Referly can confirm addresses itself.`
            : !freeFinderEnabled() && !hunterEnabled()
            ? `Add the email of someone at ${job.company} to ask for a referral (set SERPAPI_KEY to find people automatically).`
            : `We couldn't find anyone at ${job.company} to email. Add someone's email to send the referral request.`,
          code: "need_contact",
          application,
        },
      };
    }

    // A typed-in contact always opens the draft first, so the user sees who it goes to.
    if (!autoSend || contactEmail) return { status: 200, body: { application } };

    emit("sending");
    const result = await sendApplication({
      userId: user.id,
      applicationId: application.id,
      fromName: profile.full_name || "",
      to: contact.email,
      subject: email.subject,
      body: email.body,
      attachment,
    });
    if (!result.ok) return { status: 502, body: { error: result.error, application: result.application } };
    return { status: 200, body: { application: result.application } };
  } catch (e) {
    console.error(e);
    const message = errorMessage(e, "Something went wrong");
    if (appId) await admin.from("applications").update({ status: "failed", error: message }).eq("id", appId);
    return { status: 500, body: { error: message } };
  }
  };

  // Stream progress as NDJSON so the board can show "Finding a person, writing the email, sending" live.
  const encoder = new TextEncoder();
  const stream = new ReadableStream({
    async start(controller) {
      const send = (obj: Record<string, unknown>) => controller.enqueue(encoder.encode(JSON.stringify(obj) + "\n"));
      const result = await run((stage, extra) => send({ stage, ...extra }));
      send({ final: true, httpStatus: result.status, ...result.body });
      controller.close();
    },
  });
  return new Response(stream, { headers: { "Content-Type": "application/x-ndjson", "Cache-Control": "no-store" } });
}

function postContact(email: string, posterName: string | null): Contact {
  // A generic inbox (careers@, hr@) isn't the poster's own address, so don't greet them by name.
  const generic = /^(careers?|jobs?|hr|hiring|recruit\w*|talent\w*|people|resumes?|cv|apply|info|contact)$/i.test(email.split("@")[0]);
  const [first, ...rest] = (generic ? "" : posterName ?? "").split(/\s+/).filter(Boolean);
  return {
    email,
    first_name: first ?? null,
    last_name: rest.join(" ") || null,
    position: "Posted this job",
    confidence: 100,
    source: "job_post",
  };
}

function manualContact(email: string, name?: string, position?: string): Contact {
  const [first, ...rest] = (name ?? "").split(/\s+/).filter(Boolean);
  return {
    email,
    first_name: first ?? null,
    last_name: rest.join(" ") || null,
    position: position || null,
    confidence: 100,
    source: "manual",
  };
}
