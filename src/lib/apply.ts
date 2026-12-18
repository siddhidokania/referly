import "server-only";
import { createAdminClient } from "./supabase/admin";
import { sendGmail } from "./gmail";

/** Sends a drafted application and records the result. */
export async function sendApplication(opts: {
  userId: string;
  applicationId: string;
  fromName: string;
  to: string;
  subject: string;
  body: string;
}) {
  const admin = createAdminClient();
  try {
    const messageId = await sendGmail({
      userId: opts.userId,
      fromName: opts.fromName,
      to: opts.to,
      subject: opts.subject,
      body: opts.body,
    });
    const { data } = await admin
      .from("applications")
      .update({
        status: "sent",
        subject: opts.subject,
        body: opts.body,
        gmail_message_id: messageId,
        sent_at: new Date().toISOString(),
        error: null,
      })
      .eq("id", opts.applicationId)
      .eq("user_id", opts.userId)
      .select()
      .single();
    return { ok: true as const, application: data };
  } catch (e) {
    const message = e instanceof Error ? e.message : "Sending failed";
    const { data } = await admin
      .from("applications")
      .update({ status: "failed", error: message, subject: opts.subject, body: opts.body })
      .eq("id", opts.applicationId)
      .eq("user_id", opts.userId)
      .select()
      .single();
    return { ok: false as const, error: message, application: data };
  }
}
