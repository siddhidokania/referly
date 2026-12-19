import "server-only";
import type { RawJob } from "../types";
import { hashId, relativeToDate } from "./util";

type GoogleJob = {
  title: string;
  company_name: string;
  location?: string;
  via?: string;
  description?: string;
  job_id?: string;
  share_link?: string;
  detected_extensions?: { posted_at?: string; work_from_home?: boolean; salary?: string };
  apply_options?: { title: string; link: string }[];
};

/** Google Jobs via SerpAPI. Google already aggregates LinkedIn, Naukri, Indeed and company career pages. */
export async function searchGoogleJobs(query: string, location: string | null): Promise<RawJob[]> {
  const key = process.env.SERPAPI_KEY;
  if (!key) return [];
  const params = new URLSearchParams({
    engine: "google_jobs",
    q: query,
    hl: "en",
    api_key: key,
  });
  if (location) params.set("location", location);
  const res = await fetch(`https://serpapi.com/search.json?${params}`, { cache: "no-store" });
  if (!res.ok) {
    console.error("SerpAPI google_jobs failed", res.status, await res.text().catch(() => ""));
    return [];
  }
  const data = (await res.json()) as { jobs_results?: GoogleJob[] };
  return (data.jobs_results ?? []).map((j) => {
    const apply = j.apply_options?.[0]?.link ?? j.share_link ?? null;
    return {
      external_id: hashId("g", j.company_name, j.title, j.location),
      source: "google_jobs" as const,
      title: j.title,
      company: j.company_name,
      company_domain: null,
      location: j.location ?? null,
      remote: Boolean(j.detected_extensions?.work_from_home),
      description: j.description ?? null,
      apply_url: apply,
      posted_at: relativeToDate(j.detected_extensions?.posted_at),
      salary: j.detected_extensions?.salary ?? null,
    };
  });
}

export type SearchHit = { title: string; link: string; snippet: string; date?: string };

async function googleSearch(q: string, key: string): Promise<SearchHit[]> {
  const params = new URLSearchParams({ engine: "google", q, tbs: "qdr:w", num: "20", api_key: key });
  const res = await fetch(`https://serpapi.com/search.json?${params}`, { cache: "no-store" });
  if (!res.ok) {
    console.error("SerpAPI google failed", res.status);
    return [];
  }
  const data = (await res.json()) as { organic_results?: SearchHit[] };
  return data.organic_results ?? [];
}

/**
 * Public hiring posts on LinkedIn and X from the last week, found through Google search
 * (no LinkedIn or X login, no scraping behind a login). One search looks for posts that
 * ask for resumes by email, so the user can apply to the poster directly.
 */
export async function searchSocialPosts(role: string, location: string | null): Promise<SearchHit[]> {
  const key = process.env.SERPAPI_KEY;
  if (!key) return [];
  const loc = location ? ` "${location}"` : "";
  const byEmail = `("send your resume" OR "share your resume" OR "share your CV" OR "send your CV" OR "drop your resume" OR "resume to" OR "CV to")`;
  const queries = [
    `site:linkedin.com/posts ("hiring" OR "we are hiring" OR "looking for") "${role}"${loc}`,
    `site:linkedin.com/posts "${role}" ${byEmail}${loc}`,
    `(site:x.com OR site:twitter.com) "hiring" "${role}"${loc}`,
  ];
  const results = await Promise.allSettled(queries.map((q) => googleSearch(q, key)));
  const seen = new Set<string>();
  return results
    .flatMap((r) => (r.status === "fulfilled" ? r.value : []))
    .filter((r) => r.link && (/linkedin\.com\/posts\//.test(r.link) || /(^|\/\/|\.)(x|twitter)\.com\/[^/]+\/status\//.test(r.link)))
    .filter((r) => (seen.has(r.link) ? false : (seen.add(r.link), true)));
}
