import { NextResponse } from "next/server";
import { randomBytes } from "crypto";
import { getUser } from "@/lib/supabase/server";
import { gmailAuthUrl } from "@/lib/gmail";

export async function GET(req: Request) {
  const { user } = await getUser();
  if (!user) return NextResponse.redirect(new URL("/login", req.url));
  if (!process.env.GOOGLE_CLIENT_ID?.trim() || !process.env.GOOGLE_CLIENT_SECRET?.trim() || !process.env.NEXT_PUBLIC_APP_URL?.trim()) {
    // Without these, Google shows a confusing error page. Explain it in Settings instead.
    return NextResponse.redirect(new URL("/settings?gmail=setup#gmail", req.url));
  }
  const state = randomBytes(16).toString("hex");
  const res = NextResponse.redirect(gmailAuthUrl(state));
  res.cookies.set("gmail_oauth_state", state, { httpOnly: true, secure: true, sameSite: "lax", maxAge: 600, path: "/" });
  return res;
}
