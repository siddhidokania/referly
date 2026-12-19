import { NextResponse } from "next/server";
import { z } from "zod";
import { getUser } from "@/lib/supabase/server";

const Body = z.object({ enabled: z.boolean() });

/** Turns the user's job alert emails on or off. */
export async function POST(req: Request) {
  const { supabase, user } = await getUser();
  if (!user) return NextResponse.json({ error: "Not signed in" }, { status: 401 });
  const input = Body.safeParse(await req.json());
  if (!input.success) return NextResponse.json({ error: "Bad request" }, { status: 400 });
  const { error } = await supabase.from("profiles").update({ alerts_enabled: input.data.enabled }).eq("id", user.id);
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ ok: true });
}
