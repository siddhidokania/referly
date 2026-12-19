import "server-only";
import { createAdminClient } from "./supabase/admin";

const SCOPES = ["https://www.googleapis.com/auth/gmail.send", "openid", "email"];

export function redirectUri() {
  return `${process.env.NEXT_PUBLIC_APP_URL}/api/gmail/callback`;
}

export function gmailAuthUrl(state: string) {
  const params = new URLSearchParams({
    client_id: process.env.GOOGLE_CLIENT_ID!,
    redirect_uri: redirectUri(),
    response_type: "code",
    scope: SCOPES.join(" "),
    access_type: "offline",
    prompt: "consent",
    include_granted_scopes: "true",
    state,
  });
  return `https://accounts.google.com/o/oauth2/v2/auth?${params}`;
}

type TokenResponse = {
  access_token: string;
  expires_in: number;
  refresh_token?: string;
  id_token?: string;
};

export async function exchangeCode(code: string): Promise<TokenResponse> {
  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      code,
      client_id: process.env.GOOGLE_CLIENT_ID!,
      client_secret: process.env.GOOGLE_CLIENT_SECRET!,
      redirect_uri: redirectUri(),
      grant_type: "authorization_code",
    }),
  });
  if (!res.ok) throw new Error(`Google token exchange failed: ${res.status}`);
  return res.json();
}

export function emailFromIdToken(idToken?: string): string | null {
  if (!idToken) return null;
  try {
    const payload = JSON.parse(Buffer.from(idToken.split(".")[1], "base64url").toString());
    return payload.email ?? null;
  } catch {
    return null;
  }
}

async function getAccessToken(userId: string): Promise<{ token: string; email: string | null }> {
  const admin = createAdminClient();
  const { data: row } = await admin.from("gmail_tokens").select("*").eq("user_id", userId).single();
  if (!row) throw new Error("Connect your Gmail in Settings before sending.");

  if (row.access_token && row.expires_at && new Date(row.expires_at).getTime() > Date.now() + 60_000) {
    return { token: row.access_token, email: row.email };
  }
  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: process.env.GOOGLE_CLIENT_ID!,
      client_secret: process.env.GOOGLE_CLIENT_SECRET!,
      refresh_token: row.refresh_token,
      grant_type: "refresh_token",
    }),
  });
  if (!res.ok) throw new Error("Your Gmail connection expired. Reconnect it in Settings.");
  const t = (await res.json()) as TokenResponse;
  await admin
    .from("gmail_tokens")
    .update({
      access_token: t.access_token,
      expires_at: new Date(Date.now() + t.expires_in * 1000).toISOString(),
      updated_at: new Date().toISOString(),
    })
    .eq("user_id", userId);
  return { token: t.access_token, email: row.email };
}

function encodeHeader(value: string) {
  // RFC 2047 so names and subjects with non-ASCII characters survive.
  return /^[\x20-\x7e]*$/.test(value) ? value : `=?UTF-8?B?${Buffer.from(value).toString("base64")}?=`;
}

export type Attachment = { filename: string; contentType: string; data: Buffer };

const wrap76 = (b64: string) => b64.replace(/.{1,76}/g, "$&\r\n").trimEnd();

/** Sends a plain-text email (optionally with attachments) from the user's own Gmail account. */
export async function sendGmail(opts: {
  userId: string;
  fromName: string;
  to: string;
  subject: string;
  body: string;
  attachments?: Attachment[];
}): Promise<string> {
  const { token, email } = await getAccessToken(opts.userId);
  const from = email ? `${encodeHeader(opts.fromName)} <${email}>` : undefined;
  const headers = [
    from ? `From: ${from}` : null,
    `To: ${opts.to}`,
    `Subject: ${encodeHeader(opts.subject)}`,
    "MIME-Version: 1.0",
  ].filter((l): l is string => l !== null);
  const textPart = [
    'Content-Type: text/plain; charset="UTF-8"',
    "Content-Transfer-Encoding: base64",
    "",
    wrap76(Buffer.from(opts.body).toString("base64")),
  ];

  let mime: string;
  if (!opts.attachments?.length) {
    mime = [...headers, ...textPart].join("\r\n");
  } else {
    const boundary = `referly_${Date.now().toString(36)}_${Math.random().toString(36).slice(2)}`;
    const parts = [
      [`--${boundary}`, ...textPart].join("\r\n"),
      ...opts.attachments.map((a) =>
        [
          `--${boundary}`,
          `Content-Type: ${a.contentType}; name="${a.filename}"`,
          `Content-Disposition: attachment; filename="${a.filename}"`,
          "Content-Transfer-Encoding: base64",
          "",
          wrap76(a.data.toString("base64")),
        ].join("\r\n"),
      ),
    ];
    mime = [...headers, `Content-Type: multipart/mixed; boundary="${boundary}"`, "", ...parts, `--${boundary}--`].join("\r\n");
  }

  const res = await fetch("https://gmail.googleapis.com/gmail/v1/users/me/messages/send", {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify({ raw: Buffer.from(mime).toString("base64url") }),
  });
  if (!res.ok) throw new Error(`Gmail send failed (${res.status}).`);
  const data = (await res.json()) as { id: string };
  return data.id;
}
