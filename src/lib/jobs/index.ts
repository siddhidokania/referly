import "server-only";
import type { Profile, RawJob } from "../types";
import { extractHiringPosts } from "../ai";
import { searchGoogleJobs, searchLinkedInPosts } from "./serpapi";
import { searchJSearch } from "./jsearch";
import { scoreJob } from "./rank";
import { hashId, relativeToDate } from "./util";

async function linkedInJobs(role: string, location: string | null): Promise<RawJob[]> {
  const hits = await searchLinkedInPosts(role, location);
  if (!hits.length) return [];
  const posts = await extractHiringPosts(hits).catch(() => []);
  return posts
    .filter((p) => p.is_job_opening && p.company && hits[p.index])
    .map((p) => {
      const hit = hits[p.index];
      return {
        external_id: hashId("l", hit.link),
        source: "linkedin_post" as const,
        title: p.role || role,
        company: p.company,
        company_domain: null,
        location: p.location || location,
        remote: p.remote,
        description: hit.snippet,
        apply_url: hit.link,
        posted_at: relativeToDate(hit.date),
        salary: null,
      };
    });
}

/** Finds fresh jobs for a profile across every source, then ranks and dedupes them. */
export async function discoverJobs(profile: Profile) {
  const roles = (profile.target_roles.length ? profile.target_roles : profile.parsed?.suggested_roles ?? []).slice(0, 3);
  const locations = (profile.preferred_locations.length
    ? profile.preferred_locations
    : [profile.current_location ?? ""]
  )
    .filter(Boolean)
    .slice(0, 2);
  if (!locations.length) locations.push("");
  if (!roles.length) throw new Error("Add at least one target role in your profile.");

  const tasks: Promise<RawJob[]>[] = [];
  for (const role of roles) {
    for (const loc of locations) {
      const l = loc || null;
      tasks.push(searchGoogleJobs(role, l), searchJSearch(role, l));
    }
    tasks.push(linkedInJobs(role, locations[0] || null));
  }
  if (profile.remote_ok) tasks.push(searchJSearch(`${roles[0]} remote`, null));

  const results = await Promise.allSettled(tasks);
  const all = results.flatMap((r) => (r.status === "fulfilled" ? r.value : []));

  // Dedupe the same job seen on several sources (same company + title).
  const byKey = new Map<string, RawJob>();
  for (const job of all) {
    const key = `${job.company.toLowerCase().trim()}|${job.title.toLowerCase().trim()}`;
    const existing = byKey.get(key);
    if (!existing || (!existing.company_domain && job.company_domain) || (!existing.description && job.description)) {
      byKey.set(key, { ...existing, ...job, company_domain: job.company_domain ?? existing?.company_domain ?? null });
    }
  }

  return [...byKey.values()]
    .map((job) => ({ ...job, ...(({ score, reasons }) => ({ score, score_reasons: reasons }))(scoreJob(job, profile)) }))
    .sort((a, b) => b.score - a.score);
}

export function sourcesConfigured() {
  return {
    serpapi: Boolean(process.env.SERPAPI_KEY),
    jsearch: Boolean(process.env.RAPIDAPI_KEY),
  };
}
