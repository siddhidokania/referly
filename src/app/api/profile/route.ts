import { NextResponse } from "next/server";
import { z } from "zod";
import { getUser } from "@/lib/supabase/server";

const Prefs = z.object({
  full_name: z.string().max(120),
  phone: z.string().max(40).optional().default(""),
  target_roles: z.array(z.string().max(80)).max(5),
  preferred_locations: z.array(z.string().max(80)).max(5),
  current_location: z.string().max(80),
  team_size: z.enum(["any", "startup", "small", "mid", "large"]),
  remote_ok: z.boolean(),
  skills: z.array(z.string().max(60)).max(40).optional(),
  experience_years: z.number().min(0).max(60).nullable().optional(),
});

export async function POST(req: Request) {
  const { supabase, user } = await getUser();
  if (!user) return NextResponse.json({ error: "Not signed in" }, { status: 401 });

  const parsed = Prefs.safeParse(await req.json());
  if (!parsed.success) return NextResponse.json({ error: "Check the form and try again." }, { status: 400 });

  const clean = (a: string[]) => [...new Set(a.map((s) => s.trim()).filter(Boolean))];
  const { skills, experience_years, ...prefs } = parsed.data;

  // Skills and years live in the parsed resume too (used for matching and emails), so keep both in sync.
  const extra: Record<string, unknown> = {};
  if (skills !== undefined || experience_years !== undefined) {
    const { data: current } = await supabase.from("profiles").select("parsed").eq("id", user.id).single();
    if (current?.parsed) {
      extra.parsed = {
        ...current.parsed,
        ...(skills !== undefined ? { skills: clean(skills) } : {}),
        ...(experience_years != null ? { total_experience_years: experience_years } : {}),
      };
    }
    if (experience_years !== undefined) extra.experience_years = experience_years;
  }

  const { error } = await supabase
    .from("profiles")
    .update({
      ...prefs,
      ...extra,
      target_roles: clean(parsed.data.target_roles),
      preferred_locations: clean(parsed.data.preferred_locations),
      onboarded: true,
      updated_at: new Date().toISOString(),
    })
    .eq("id", user.id);
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ ok: true });
}
