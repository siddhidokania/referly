import "server-only";
import { createAdminClient } from "./supabase/admin";
import { sendGmail, type Attachment } from "./gmail";

const CONTENT_TYPES: Record<string, string> = {
  pdf: "application/pdf",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  txt: "text/plain",
};

/** The user's uploaded resume as an email attachment, or null if it can't be loaded. */
export async function loadResumeAttachment(resumePath: string | null, fullName: string | null): Promise<Attachment | null> {
  if (!resumePath) return null;
  try {
    const { data, error } = await createAdminClient().storage.from("resumes").download(resumePath);
    if (error || !data) return null;
    const ext = resumePath.split(".").pop()?.toLowerCase() ?? "pdf";
    const base = (fullName || "Resume").replace(/[^\w ]+/g, "").trim().replace(/\s+/g, "_") || "Resume";
    return {
      filename: `${base}_Resume.${ext}`,
      contentType: CONTENT_TYPES[ext] ?? "application/octet-stream",
      data: Buffer.from(await data.arrayBuffer()),
    };
  } catch {
    return null;
  }
}

/** A long-lived private link to the resume, used to answer "resume link" questions in forms. */
export async function resumeSignedLink(resumePath: string | null): Promise<string | null> {
  if (!resumePath) return null;
  const { data } = await createAdminClient().storage.from("resumes").createSignedUrl(resumePath, 60 * 60 * 24 * 180);
  return data?.signedUrl ?? null;
}

/** Sends a drafted application and records the result. */
export async function sendApplication(opts: {
  userId: string;
  applicationId: string;
  fromName: string;
  to: string;
  subject: string;
  body: string;
  attachment?: Attachment | null;
}) {
  const admin = createAdminClient();
  try {
    const messageId = await sendGmail({
      userId: opts.userId,
      fromName: opts.fromName,
      to: opts.to,
      subject: opts.subject,
      body: opts.body,
      attachments: opts.attachment ? [opts.attachment] : undefined,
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
