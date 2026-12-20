import "server-only";
import { createAdminClient } from "./supabase/admin";
import type { Profile, RawJob } from "./types";
import { companySiteJobs } from "./jobs/ats";
import { linkedinPostsViaApify, apifyConfigured } from "./jobs/apify";
import { searchGoogleJobs } from "./jobs/serpapi";
import { searchJSearch } from "./jobs/jsearch";
import { socialPostJobs } from "./jobs/posts";
import { findEmails, pickApplyEmail } from "./jobs/emails";
import { scoreJob } from "./jobs/rank";
import { experienceFits } from "./experience";
import { profileLevel } from "./profile-values";

/**
 * The always-on job collector, modelled on how Hopin works:
 *
 * 1. A scheduler calls /api/cron/ingest every few minutes, day and night (not when a user clicks).
 * 2. Each run asks every source only for what is new, once for all users, and adds unseen jobs
 *    to one shared pool (public.job_pool).
 * 3. Every new job is matched against every user's profile and copied into the feeds it fits,
 *    so a job posted minutes ago shows up at the top of the matching users' feeds.
 *
 * Free sources run every time. Sources with a monthly quota run only every N minutes:
 *   APIFY_EVERY_MINUTES   (default 60)   LinkedIn posts from the last hour, via Apify
 *   SEARCH_EVERY_MINUTES  (default 180)  SerpAPI Google Jobs + JSearch + Google search for posts
 */

const APIFY_EVERY = Number(process.env.APIFY_EVERY_MINUTES ?? 60);
const SEARCH_EVERY = Number(process.env.SEARCH_EVERY_MINUTES ?? 180);
/** A job is copied into a user's feed only at this match score or above. */
const FEED_MIN_SCORE = Number(process.env.FEED_MIN_SCORE ?? 30);
/** Jobs older than this are never added to the pool. */
const MAX_AGE_DAYS = 14;

type SourceRun = { source: string; ran: boolean; found: number; added?: number; error?: string };

function rolesOf(p: Profile) {
  return (p.target_roles.length ? p.target_roles : p.parsed?.suggested_roles ?? []).slice(0, 3);
}

async function dueSources(names: string[], everyMinutes: Record<string, number>) {
  const admin = createAdminClient();
  const { data } = await admin.from("ingest_runs").select("source, last_run_at").in("source", names);
  const last = new Map((data ?? []).map((r) => [r.source as string, new Date(r.last_run_at as string).getTime()]));
  return new Set(names.filter((n) => !last.has(n) || Date.now() - last.get(n)! >= (everyMinutes[n] ?? 0) * 6e4 - 30_000));
}

async function markRun(source: string, found: number, error?: string) {
  await createAdminClient()
    .from("ingest_runs")
    .upsert({ source, last_run_at: new Date().toISOString(), last_found: found, last_error: error ?? null }, { onConflict: "source" });
}

/** The single most-wanted search across all users this run, rotating so every role gets a turn. */
function pickSearch(profiles: Profile[], slot: number) {
  const roles = new Map<string, number>();
  const places = new Map<string, number>();
  for (const p of profiles) {
    for (const r of rolesOf(p)) roles.set(r.toLowerCase().trim(), (roles.get(r.toLowerCase().trim()) ?? 0) + 1);
    const loc = p.preferred_locations[0] || p.current_location;
    if (loc) places.set(loc, (places.get(loc) ?? 0) + 1);
  }
  const ranked = [...roles.entries()].sort((a, b) => b[1] - a[1]).map(([r]) => r);
  const place = [...places.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
  return { allRoles: ranked, role: ranked.length ? ranked[slot % ranked.length] : null, place };
}

const fresh = (j: RawJob) => !j.posted_at || Date.now() - new Date(j.posted_at).getTime() <= MAX_AGE_DAYS * 864e5;

/** Adds jobs the pool hasn't seen. Returns only the new ones. */
async function addToPool(jobs: RawJob[]): Promise<RawJob[]> {
  if (!jobs.length) return [];
  const admin = createAdminClient();
  const byId = new Map<string, RawJob>();
  for (const j of jobs) if (j.title && j.company && !byId.has(j.external_id)) byId.set(j.external_id, j);
  const ids = [...byId.keys()];
  const known = new Set<string>();
  for (let i = 0; i < ids.length; i += 200) {
    const { data, error } = await admin.from("job_pool").select("external_id").in("external_id", ids.slice(i, i + 200));
    if (error) throw error;
    for (const r of data ?? []) known.add(r.external_id as string);
  }
  const added = ids.filter((id) => !known.has(id)).map((id) => byId.get(id)!);
  if (!added.length) return [];
  const rows = added.map((j) => ({
    external_id: j.external_id,
    source: j.source,
    title: j.title,
    company: j.company,
    company_domain: j.company_domain,
    location: j.location,
    remote: j.remote,
    description: j.description,
    apply_url: j.apply_url,
    apply_email: j.apply_email ?? pickApplyEmail(findEmails(j.description), j.company),
    poster_name: j.poster_name ?? null,
    posted_at: j.posted_at ?? new Date().toISOString(),
    salary: j.salary,
  }));
  const { error } = await admin.from("job_pool").upsert(rows, { onConflict: "external_id", ignoreDuplicates: true });
  if (error) throw error;
  return rows as RawJob[];
}

/** Copies the jobs that fit a user into their feed. Jobs already in the feed keep their state. */
export async function matchJobsToUser(profile: Profile, jobs: RawJob[]): Promise<number> {
  if (!jobs.length || !profile.parsed) return 0;
  const level = profileLevel(profile);
  const matches = jobs
    .filter((j) => experienceFits(j, level))
    .map((j) => {
      const { score, reasons } = scoreJob(j, profile);
      return {
        user_id: profile.id,
        external_id: j.external_id,
        source: j.source,
        title: j.title,
        company: j.company,
        company_domain: j.company_domain,
        location: j.location,
        remote: j.remote,
        description: j.description,
        apply_url: j.apply_url,
        apply_email: j.apply_email ?? null,
        poster_name: j.poster_name ?? null,
        posted_at: j.posted_at,
        salary: j.salary,
        score,
        score_reasons: reasons,
      };
    })
    .filter((j) => j.score >= FEED_MIN_SCORE);
  if (!matches.length) return 0;
  const { data, error } = await createAdminClient()
    .from("jobs")
    .upsert(matches.slice(0, 200), { onConflict: "user_id,external_id", ignoreDuplicates: true })
    .select("id");
  if (error) throw error;
  return data?.length ?? 0;
}

/** Fills a user's feed from what the pool already found recently (used on sign-up and on "Find new jobs"). */
export async function matchRecentPoolToUser(profile: Profile, days = 3): Promise<number> {
  const since = new Date(Date.now() - days * 864e5).toISOString();
  const { data, error } = await createAdminClient()
    .from("job_pool")
    .select("*")
    .gte("first_seen_at", since)
    .order("first_seen_at", { ascending: false })
    .limit(1000);
  if (error) {
    // The pool table doesn't exist until update-6 is run. Searching still works without it.
    if (/job_pool/.test(error.message)) return 0;
    throw error;
  }
  return matchJobsToUser(profile, (data ?? []) as RawJob[]);
}

/** One collector run. Safe to call as often as every minute. */
export async function runIngest() {
  const admin = createAdminClient();
  const { data: profileRows, error } = await admin.from("profiles").select("*").eq("onboarded", true).not("parsed", "is", null).limit(1000);
  if (error) throw error;
  const profiles = (profileRows ?? []) as Profile[];

  const slot = Math.floor(Date.now() / 6e4);
  const { allRoles, role, place } = pickSearch(profiles, slot);
  const due = await dueSources(["apify", "search"], { apify: APIFY_EVERY, search: SEARCH_EVERY });

  const runs: SourceRun[] = [];
  const found: RawJob[] = [];

  const collect = async (source: string, quota: boolean, task: () => Promise<RawJob[]>) => {
    try {
      const jobs = (await task()).filter(fresh);
      found.push(...jobs);
      runs.push({ source, ran: true, found: jobs.length });
      if (quota) await markRun(source, jobs.length);
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      console.error("Collector source failed:", source, msg);
      runs.push({ source, ran: true, found: 0, error: msg });
      if (quota) await markRun(source, 0, msg);
    }
  };

  const tasks: Promise<void>[] = [
    collect("company_sites", false, async () => {
      const { jobs, warnings } = await companySiteJobs(MAX_AGE_DAYS);
      if (warnings.length) console.warn("Career feeds:", warnings.join("; "));
      return jobs;
    }),
  ];
  if (apifyConfigured() && allRoles.length && due.has("apify")) {
    // Rotate through roles three at a time so every role gets searched.
    const start = (Math.floor(slot / Math.max(1, APIFY_EVERY)) * 3) % allRoles.length;
    const roles = [...allRoles.slice(start), ...allRoles.slice(0, start)].slice(0, 3);
    tasks.push(collect("apify", true, () => linkedinPostsViaApify(roles, place)));
  } else runs.push({ source: "apify", ran: false, found: 0 });

  if (role && due.has("search") && (process.env.SERPAPI_KEY || process.env.RAPIDAPI_KEY)) {
    tasks.push(
      collect("search", true, async () => {
        const settled = await Promise.allSettled([
          searchGoogleJobs(role, place),
          searchJSearch(role, place, undefined, "today"),
          socialPostJobs(role, place, "day"),
        ]);
        const ok = settled.flatMap((r) => (r.status === "fulfilled" ? r.value : []));
        const failed = settled.find((r): r is PromiseRejectedResult => r.status === "rejected");
        if (!ok.length && failed) throw failed.reason;
        // Keep only what was posted in the last 2 days; older jobs were already found by earlier runs.
        return ok.filter((j) => !j.posted_at || Date.now() - new Date(j.posted_at).getTime() <= 2 * 864e5);
      }),
    );
  } else runs.push({ source: "search", ran: false, found: 0 });

  await Promise.all(tasks);

  const added = await addToPool(found);
  let matched = 0;
  const userErrors: string[] = [];
  for (const p of profiles) {
    try {
      matched += await matchJobsToUser(p, added);
    } catch (e) {
      userErrors.push(`${p.id}: ${e instanceof Error ? e.message : e}`);
    }
  }
  if (userErrors.length) console.error("Collector match errors:", userErrors.slice(0, 5));

  return { users: profiles.length, found: found.length, newJobs: added.length, addedToFeeds: matched, sources: runs };
}
