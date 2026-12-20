import "server-only";
import type { Profile, RawJob } from "../types";
import { searchGoogleJobs } from "./serpapi";
import { socialPostJobs } from "./posts";
import { findEmails, pickApplyEmail } from "./emails";
import { experienceFits } from "../experience";
import { resolveEmployer } from "../employer";
import { profileLevel } from "../profile-values";
import { searchJSearch } from "./jsearch";
import { scoreJob } from "./rank";

export type DiscoverOptions = {
  /**
   * A small search for scheduled alerts: one target role (rotating each run) and one
   * location, so a daily run costs about 4 SerpAPI searches per user instead of ~15.
   */
  light?: boolean;
  /** Which role to use in a light search; rotates through the user's roles. */
  roleIndex?: number;
};

/** Finds fresh jobs for a profile across every source, then ranks and dedupes them. */
export async function discoverJobs(profile: Profile, opts: DiscoverOptions = {}) {
  const allRoles = profile.target_roles.length ? profile.target_roles : profile.parsed?.suggested_roles ?? [];
  const roles = opts.light && allRoles.length
    ? [allRoles[(opts.roleIndex ?? 0) % Math.min(allRoles.length, 3)]]
    : allRoles.slice(0, 3);
  const locations = (profile.preferred_locations.length
    ? profile.preferred_locations
    : [profile.current_location ?? ""]
  )
    .filter(Boolean)
    .slice(0, opts.light ? 1 : 2);
  if (!locations.length) locations.push("");
  if (!roles.length) throw new Error("Add at least one target role in your profile.");

  // Ask the job sources for roles at the user's level, then drop anything that asks for more experience.
  const level = profileLevel(profile);
  const boardQuery = (role: string) =>
    level === "student" ? `${role} internship` : level === "fresher" || level === "0-1" ? `${role} fresher` : role;

  const tasks: Promise<RawJob[]>[] = [];
  for (const role of roles) {
    for (const loc of locations) {
      const l = loc || null;
      tasks.push(searchGoogleJobs(boardQuery(role), l), searchJSearch(role, l, level));
    }
    tasks.push(socialPostJobs(role, locations[0] || null));
  }
  if (profile.remote_ok && !opts.light) tasks.push(searchJSearch(`${roles[0]} remote`, null, level));

  const results = await Promise.allSettled(tasks);
  const all = results
    .flatMap((r) => (r.status === "fulfilled" ? r.value : []))
    .map((job) => {
      // Job sites and blogs repost jobs under their own name ("codingcircle" for a Cisco job).
      // Use the real employer so we contact the company that's hiring, not the blog.
      const employer = resolveEmployer(job);
      if (!employer.reposted || !employer.resolved || employer.name === job.company) return job;
      return { ...job, company: employer.name, company_domain: null };
    });
  // One message per failing source, so the user can see why a search came back empty.
  const warnings = [
    ...new Set(
      results.flatMap((r) => (r.status === "rejected" ? [r.reason instanceof Error ? r.reason.message : String(r.reason)] : [])),
    ),
  ];

  // Dedupe the same job seen on several sources (same company + title).
  const byKey = new Map<string, RawJob>();
  for (const job of all) {
    const key = `${job.company.toLowerCase().trim()}|${job.title.toLowerCase().trim()}`;
    const existing = byKey.get(key);
    if (!existing || (!existing.company_domain && job.company_domain) || (!existing.description && job.description)) {
      byKey.set(key, {
        ...existing,
        ...job,
        company_domain: job.company_domain ?? existing?.company_domain ?? null,
        apply_email: job.apply_email ?? existing?.apply_email ?? null,
        poster_name: job.poster_name ?? existing?.poster_name ?? null,
      });
    } else if (!existing.apply_email && job.apply_email) {
      byKey.set(key, { ...existing, apply_email: job.apply_email, poster_name: job.poster_name ?? existing.poster_name ?? null });
    }
  }

  const jobs = [...byKey.values()]
    .filter((job) => experienceFits(job, level))
    // Job board descriptions sometimes say "email your resume to ..." too.
    .map((job) => {
      const social = job.source === "linkedin_post" || job.source === "x_post";
      // Re-check every address against the (possibly corrected) employer.
      const apply_email = pickApplyEmail(
        job.apply_email ? [job.apply_email] : findEmails(job.description),
        job.company,
        { requireCompanyDomain: !social },
      );
      return { ...job, apply_email };
    })
    .map((job) => ({ ...job, ...(({ score, reasons }) => ({ score, score_reasons: reasons }))(scoreJob(job, profile)) }))
    .sort((a, b) => b.score - a.score);
  return Object.assign(jobs, { warnings });
}

export function sourcesConfigured() {
  return {
    serpapi: Boolean(process.env.SERPAPI_KEY),
    jsearch: Boolean(process.env.RAPIDAPI_KEY),
  };
}
