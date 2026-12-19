import type { Profile } from "./types";
import { levelFromYears, type ExperienceLevel } from "./experience";

// Plain helpers (no "use client"), so both server pages and client components can use them.

export type ProfileValues = {
  full_name: string;
  phone: string;
  target_roles: string[];
  preferred_locations: string[];
  current_location: string;
  team_size: "any" | "startup" | "small" | "mid" | "large";
  remote_ok: boolean;
  skills: string[];
  experience_years: number | null;
  experience_level: ExperienceLevel;
  linkedin_url: string;
  portfolio_url: string;
  resume_url: string;
};

export function toValues(p: Profile): ProfileValues {
  return {
    full_name: p.full_name ?? "",
    phone: p.phone ?? "",
    target_roles: p.target_roles ?? [],
    preferred_locations: p.preferred_locations ?? [],
    current_location: p.current_location ?? "",
    team_size: (p.team_size as ProfileValues["team_size"]) ?? "any",
    remote_ok: p.remote_ok ?? true,
    skills: p.parsed?.skills ?? [],
    experience_years: p.experience_years ?? p.parsed?.total_experience_years ?? null,
    experience_level: profileLevel(p),
    linkedin_url: p.linkedin_url ?? "",
    portfolio_url: p.portfolio_url ?? "",
    resume_url: p.resume_url ?? "",
  };
}

/** The user's experience level: what they picked, or worked out from their years. */
export function profileLevel(p: Pick<Profile, "parsed" | "experience_years">): ExperienceLevel {
  return p.parsed?.experience_level ?? levelFromYears(p.experience_years ?? p.parsed?.total_experience_years ?? null);
}
