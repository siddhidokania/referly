import { NextResponse } from "next/server";
import { z } from "zod";
import { getUser } from "@/lib/supabase/server";
import { errorMessage } from "@/lib/errors";
import { getProfile, saveProfile } from "@/lib/profile";
import { LEVEL_IDS, levelInfo } from "@/lib/experience";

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
  experience_level: z.enum(LEVEL_IDS).optional(),
  linkedin_url: z.union([z.url().max(300), z.literal("")]).optional(),
  portfolio_url: z.union([z.url().max(300), z.literal("")]).optional(),
  resume_url: z.union([z.url().max(500), z.literal("")]).optional(),
});

export async function POST(req: Request) {
  const { user } = await getUser();
  if (!user) return NextResponse.json({ error: "Not signed in" }, { status: 401 });

  const parsed = Prefs.safeParse(await req.json());
  if (!parsed.success) return NextResponse.json({ error: "Check the form and try again (links must start with https://)." }, { status: 400 });

  const clean = (a: string[]) => [...new Set(a.map((s) => s.trim()).filter(Boolean))];
  const { skills, experience_level, linkedin_url, portfolio_url, resume_url, ...prefs } = parsed.data;
  const links: Record<string, string | null> = {};
  if (linkedin_url !== undefined) links.linkedin_url = linkedin_url || null;
  if (portfolio_url !== undefined) links.portfolio_url = portfolio_url || null;
  if (resume_url !== undefined) links.resume_url = resume_url || null;

  // The level decides the years used for matching and emails.
  const experience_years = experience_level ? levelInfo(experience_level).years : parsed.data.experience_years;

  // Skills, years and level live in the parsed resume too (used for matching and emails), so keep both in sync.
  const extra: Record<string, unknown> = {};
  if (skills !== undefined || experience_years !== undefined || experience_level !== undefined) {
    const current = await getProfile(user.id).catch(() => null);
    if (current?.parsed) {
      extra.parsed = {
        ...current.parsed,
        ...(skills !== undefined ? { skills: clean(skills) } : {}),
        ...(experience_years != null ? { total_experience_years: experience_years } : {}),
        ...(experience_level ? { experience_level } : {}),
      };
    }
    if (experience_years !== undefined) extra.experience_years = experience_years;
  }

  try {
    await saveProfile(
      user.id,
      {
        ...prefs,
        ...extra,
        ...links,
        target_roles: clean(parsed.data.target_roles),
        preferred_locations: clean(parsed.data.preferred_locations),
        onboarded: true,
        updated_at: new Date().toISOString(),
      },
      user.email,
    );
  } catch (e) {
    console.error("Saving profile failed", e);
    return NextResponse.json({ error: errorMessage(e, "Couldn't save your profile") }, { status: 500 });
  }
  return NextResponse.json({ ok: true });
}
