import type { Profile, RawJob } from "../types";
import { isEarlyCareer, isInternship, requiredYears } from "../experience";
import { profileLevel } from "../profile-values";

const STOP = new Set(["and", "or", "the", "a", "of", "for", "in", "to", "with", "at", "-", "&", "/", "i", "ii", "iii"]);
const tokens = (s: string) =>
  s
    .toLowerCase()
    .split(/[^a-z0-9+#.]+/)
    .filter((t) => t.length > 1 && !STOP.has(t));

const TEAM_HINTS: Record<string, RegExp> = {
  startup: /\b(startup|start-up|early[- ]stage|seed|series a|founding)\b/i,
  small: /\b(small team|startup|series [ab]|\d{1,2} (people|employees))\b/i,
  mid: /\b(series [cd]|scale-?up|growing team|mid-sized)\b/i,
  large: /\b(fortune 500|global leader|multinational|mnc|enterprise|10,000\+|\d{2},\d{3} employees)\b/i,
};

/**
 * Scores a job 0-100 against the profile. Cheap and deterministic so a refresh
 * of a few hundred jobs costs nothing.
 */
export function scoreJob(job: RawJob, profile: Profile): { score: number; reasons: string[] } {
  const reasons: string[] = [];
  let score = 0;

  // Title vs target roles: up to 40.
  const roles = profile.target_roles.length ? profile.target_roles : profile.parsed?.suggested_roles ?? [];
  const titleTokens = new Set(tokens(job.title));
  let best = 0;
  let bestRole = "";
  for (const r of roles) {
    const rt = tokens(r);
    if (!rt.length) continue;
    const hit = rt.filter((t) => titleTokens.has(t)).length / rt.length;
    if (hit > best) {
      best = hit;
      bestRole = r;
    }
  }
  score += Math.round(best * 40);
  if (best >= 0.5) reasons.push(`Matches “${bestRole}”`);

  // Skills mentioned in the description: up to 30.
  const skills = profile.parsed?.skills ?? [];
  const text = `${job.title} ${job.description ?? ""}`.toLowerCase();
  const matched = skills.filter((s) => s.length > 1 && text.includes(s.toLowerCase()));
  if (skills.length) {
    score += Math.round(Math.min(1, matched.length / Math.min(8, skills.length)) * 30);
    if (matched.length) reasons.push(`${matched.length} of your skills: ${matched.slice(0, 4).join(", ")}`);
  }

  // Location: up to 15.
  const loc = (job.location ?? "").toLowerCase();
  const prefs = [...profile.preferred_locations, profile.current_location ?? ""].filter(Boolean);
  const locHit = prefs.find((p) => loc.includes(p.toLowerCase().split(",")[0].trim()));
  if (locHit) {
    score += 15;
    reasons.push(`In ${locHit.split(",")[0]}`);
  } else if (job.remote && profile.remote_ok) {
    score += 12;
    reasons.push("Remote");
  }

  // Recency: up to 10.
  if (job.posted_at) {
    const days = (Date.now() - new Date(job.posted_at).getTime()) / 864e5;
    score += days <= 1 ? 10 : days <= 3 ? 8 : days <= 7 ? 5 : days <= 14 ? 2 : 0;
    if (days <= 3) reasons.push("Posted recently");
  }

  // Team size hint: up to 5.
  const pref = profile.team_size;
  if (pref && pref !== "any" && TEAM_HINTS[pref]?.test(job.description ?? "")) {
    score += 5;
    reasons.push("Team size fits");
  }

  // Experience: up to 10 when the job clearly fits the user's level.
  const level = profileLevel(profile);
  const need = requiredYears(job);
  if (level === "student" && isInternship(job.title)) {
    score += 10;
    reasons.push("Internship");
  } else if (isEarlyCareer(level) && need === 0) {
    score += 10;
    reasons.push("Open to freshers");
  } else if (need !== null && !isEarlyCareer(level)) {
    score += 6;
  }

  return { score: Math.min(100, score), reasons };
}
