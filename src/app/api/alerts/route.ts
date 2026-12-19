import { NextResponse } from "next/server";
import { z } from "zod";
import { getUser } from "@/lib/supabase/server";
import { saveProfile } from "@/lib/profile";
import { errorMessage } from "@/lib/errors";

const Body = z.object({ enabled: z.boolean() });

/** Turns the user's job alert emails on or off. */
export async function POST(req: Request) {
  const { user } = await getUser();
  if (!user) return NextResponse.json({ error: "Not signed in" }, { status: 401 });
  const input = Body.safeParse(await req.json());
  if (!input.success) return NextResponse.json({ error: "Bad request" }, { status: 400 });
  try {
    await saveProfile(user.id, { alerts_enabled: input.data.enabled }, user.email);
  } catch (e) {
    return NextResponse.json({ error: errorMessage(e) }, { status: 500 });
  }
  return NextResponse.json({ ok: true });
}
