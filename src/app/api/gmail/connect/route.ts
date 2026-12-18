import { NextResponse } from "next/server";
import { randomBytes } from "crypto";
import { getUser } from "@/lib/supabase/server";
import { gmailAuthUrl } from "@/lib/gmail";

export async function GET(req: Request) {
  const { user } = await getUser();
  if (!user) return NextResponse.redirect(new URL("/login", req.url));
  const state = randomBytes(16).toString("hex");
  const res = NextResponse.redirect(gmailAuthUrl(state));
  res.cookies.set("gmail_oauth_state", state, { httpOnly: true, secure: true, sameSite: "lax", maxAge: 600, path: "/" });
  return res;
}
