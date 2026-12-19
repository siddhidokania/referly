import { NextResponse } from "next/server";
import { getUser } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";

/** The user finished a "needs your click" step (submitted the form or applied on the site). */
export async function POST(_req: Request, ctx: RouteContext<"/api/applications/[id]/done">) {
  const { id } = await ctx.params;
  const { user } = await getUser();
  if (!user) return NextResponse.json({ error: "Not signed in" }, { status: 401 });
  // Applications have no user update policy, so write with the server key, scoped to this user.
  const { error } = await createAdminClient()
    .from("applications")
    .update({ action_done: true })
    .eq("id", id)
    .eq("user_id", user.id);
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ ok: true });
}
