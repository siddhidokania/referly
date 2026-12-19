import { NextResponse } from "next/server";
import { getUser } from "@/lib/supabase/server";

/** Swipe left: hide the job so it doesn't come back. */
export async function POST(_req: Request, ctx: RouteContext<"/api/jobs/[id]/skip">) {
  const { id } = await ctx.params;
  const { supabase, user } = await getUser();
  if (!user) return NextResponse.json({ error: "Not signed in" }, { status: 401 });
  const { error } = await supabase.from("jobs").update({ hidden: true }).eq("id", id).eq("user_id", user.id);
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ ok: true });
}
