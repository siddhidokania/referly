import { NextResponse } from "next/server";
import { z } from "zod";
import { getUser } from "@/lib/supabase/server";
import { getUsage } from "@/lib/billing";
import { sendApplication } from "@/lib/apply";

const Body = z.object({ subject: z.string().min(1).max(200), body: z.string().min(20).max(5000) });

/** Sends a reviewed draft, with any edits the user made. */
export async function POST(req: Request, ctx: RouteContext<"/api/applications/[id]/send">) {
  const { id } = await ctx.params;
  const { supabase, user } = await getUser();
  if (!user) return NextResponse.json({ error: "Not signed in" }, { status: 401 });

  const input = Body.safeParse(await req.json());
  if (!input.success) return NextResponse.json({ error: "Subject and message are required." }, { status: 400 });

  const [{ data: app }, { data: profile }, usage] = await Promise.all([
    supabase.from("applications").select("*").eq("id", id).single(),
    supabase.from("profiles").select("full_name").eq("id", user.id).single(),
    getUsage(supabase, user.id),
  ]);
  if (!app) return NextResponse.json({ error: "Not found" }, { status: 404 });
  if (app.status === "sent") return NextResponse.json({ error: "Already sent." }, { status: 409 });
  if (!usage.canSend) return NextResponse.json({ error: usage.reason, code: "limit" }, { status: 402 });

  const result = await sendApplication({
    userId: user.id,
    applicationId: id,
    fromName: profile?.full_name || "",
    to: app.contact_email,
    subject: input.data.subject,
    body: input.data.body,
  });
  if (!result.ok) return NextResponse.json({ error: result.error }, { status: 502 });
  return NextResponse.json({ application: result.application });
}
