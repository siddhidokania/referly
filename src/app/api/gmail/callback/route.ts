import { NextResponse, type NextRequest } from "next/server";
import { getUser } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { emailFromIdToken, exchangeCode } from "@/lib/gmail";

export async function GET(req: NextRequest) {
  const { user } = await getUser();
  const back = (q: string) => NextResponse.redirect(new URL(`/settings?gmail=${q}`, req.url));
  if (!user) return NextResponse.redirect(new URL("/login", req.url));

  const code = req.nextUrl.searchParams.get("code");
  const state = req.nextUrl.searchParams.get("state");
  if (!code || !state || state !== req.cookies.get("gmail_oauth_state")?.value) return back("error");

  try {
    const tokens = await exchangeCode(code);
    if (!tokens.refresh_token) return back("error");
    const admin = createAdminClient();
    await admin.from("gmail_tokens").upsert({
      user_id: user.id,
      email: emailFromIdToken(tokens.id_token),
      refresh_token: tokens.refresh_token,
      access_token: tokens.access_token,
      expires_at: new Date(Date.now() + tokens.expires_in * 1000).toISOString(),
      updated_at: new Date().toISOString(),
    });
    const res = back("connected");
    res.cookies.delete("gmail_oauth_state");
    return res;
  } catch (e) {
    console.error(e);
    return back("error");
  }
}
