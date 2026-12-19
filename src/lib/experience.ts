/**
 * Experience levels and matching jobs to them. Plain module (no "use client" or
 * "server-only") so the form and the job search share the same list.
 */

export const LEVELS = [
  { id: "student", label: "Student (internships)", years: 0, max: 0 },
  { id: "fresher", label: "Fresher (0 years)", years: 0, max: 0 },
  { id: "0-1", label: "Less than 1 year", years: 0.5, max: 1 },
  { id: "1-3", label: "1 to 3 years", years: 2, max: 3 },
  { id: "3-5", label: "3 to 5 years", years: 4, max: 5 },
  { id: "5-8", label: "5 to 8 years", years: 6.5, max: 8 },
  { id: "8+", label: "8+ years", years: 10, max: 99 },
] as const;

export type ExperienceLevel = (typeof LEVELS)[number]["id"];
export const LEVEL_IDS = LEVELS.map((l) => l.id) as [ExperienceLevel, ...ExperienceLevel[]];

export function levelFromYears(years: number | null | undefined): ExperienceLevel {
  if (years == null || years <= 0) return "fresher";
  if (years < 1) return "0-1";
  if (years < 3) return "1-3";
  if (years < 5) return "3-5";
  if (years < 8) return "5-8";
  return "8+";
}

export function levelInfo(id: ExperienceLevel) {
  return LEVELS.find((l) => l.id === id) ?? LEVELS[1];
}

export function isEarlyCareer(id: ExperienceLevel) {
  return id === "student" || id === "fresher" || id === "0-1";
}

const ENTRY = /\b(freshers?|entry[- ]level|new grads?|graduate (?:engineer|trainee|program)|campus|interns?|internship|trainee|apprentice|no (?:prior )?experience|0\s*(?:-|–|to)\s*[12]\s*(?:years?|yrs?))\b/i;
const INTERN = /\b(interns?|internship)\b/i;
const SENIOR_TITLE = /\b(senior|sr\.?|lead|staff|principal|architect|manager|head|director|vp|vice president)\b/i;
const MID_TITLE = /\b(ii|2|sde[- ]?2|level 2|l2)\b/i;
const THIRD_TITLE = /\b(iii|3|sde[- ]?3|level 3|l3)\b/i;

/**
 * The minimum years of experience a job asks for, read from its title and
 * description ("4+ years", "6-8 yrs", "minimum 3 years of experience",
 * "Senior ..."). 0 for fresher/intern roles, null when it doesn't say.
 */
export function requiredYears(job: { title: string; description: string | null }): number | null {
  const title = job.title ?? "";
  const text = `${title}\n${job.description ?? ""}`;
  if (ENTRY.test(title)) return 0;

  const NUM = String.raw`(\d{1,2}(?:\.\d)?)`;
  const YRS = String.raw`(?:years?|yrs?)`;
  const patterns = [
    new RegExp(String.raw`${NUM}\s*(?:\+|plus)\s*${YRS}`, "gi"),
    new RegExp(String.raw`${NUM}\s*(?:-|–|to)\s*\d{1,2}\s*${YRS}`, "gi"),
    new RegExp(String.raw`(?:minimum|min\.?|at\s*least|atleast)\s*(?:of\s*)?${NUM}\s*${YRS}`, "gi"),
    new RegExp(String.raw`${NUM}\s*${YRS}\s*(?:of\s*)?(?:[\w/+.-]+\s){0,4}?(?:experience|exp\b)`, "gi"),
  ];
  const found: number[] = [];
  for (const re of patterns) {
    for (const m of text.matchAll(re)) {
      const n = Number(m[1]);
      if (!Number.isFinite(n) || n > 20) continue;
      // Only count numbers that are about experience, not "5 years old company".
      const around = text.slice(Math.max(0, m.index! - 60), m.index! + m[0].length + 60).toLowerCase();
      if (!/exp/.test(around) && !/\+|minimum|at\s*least/.test(m[0].toLowerCase())) continue;
      found.push(n);
    }
  }
  if (found.length) return Math.min(...found);
  if (ENTRY.test(text)) return 0;
  if (SENIOR_TITLE.test(title)) return 4;
  if (THIRD_TITLE.test(title)) return 4;
  if (MID_TITLE.test(title)) return 2;
  return null;
}

/**
 * Whether someone at this level could get the job. Allows a year of stretch
 * ("1-2 years" is fine for a fresher), never more.
 */
export function experienceFits(job: { title: string; description: string | null }, level: ExperienceLevel): boolean {
  const info = levelInfo(level);
  const need = requiredYears(job);
  if (level === "student") {
    // Students can do internships and roles that ask for no experience.
    return INTERN.test(job.title) || need === 0 || (need === null && !SENIOR_TITLE.test(job.title));
  }
  // Someone with a few years' experience doesn't want internships.
  if (!isEarlyCareer(level) && INTERN.test(job.title)) return false;
  if (need === null) return !(isEarlyCareer(level) && SENIOR_TITLE.test(job.title));
  return need <= info.max + 1;
}

export function isInternship(title: string) {
  return INTERN.test(title);
}
