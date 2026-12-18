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

/** Public LinkedIn hiring posts found through Google search (no LinkedIn scraping, no login). */
export async function searchLinkedInPosts(role: string, location: string | null): Promise<SearchHit[]> {
  const key = process.env.SERPAPI_KEY;
  if (!key) return [];
  const q = `site:linkedin.com/posts ("hiring" OR "we are hiring" OR "looking for") "${role}"${
    location ? ` "${location}"` : ""
  }`;
  const params = new URLSearchParams({ engine: "google", q, tbs: "qdr:w", num: "20", api_key: key });
  const res = await fetch(`https://serpapi.com/search.json?${params}`, { cache: "no-store" });
  if (!res.ok) {
    console.error("SerpAPI google failed", res.status);
    return [];
  }
  const data = (await res.json()) as { organic_results?: SearchHit[] };
  return (data.organic_results ?? []).filter((r) => r.link?.includes("linkedin.com/posts"));
}
