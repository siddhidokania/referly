import "server-only";
import type { RawJob } from "../types";
import { domainFromUrl, hashId } from "./util";
import type { ExperienceLevel } from "../experience";

type JSearchJob = {
  job_id: string;
  job_title: string;
  employer_name: string;
  employer_website?: string | null;
  job_location?: string | null;
  job_city?: string | null;
  job_country?: string | null;
  job_is_remote?: boolean;
  job_description?: string;
  job_apply_link?: string;
  job_posted_at_datetime_utc?: string | null;
  job_min_salary?: number | null;
  job_max_salary?: number | null;
  job_salary_currency?: string | null;
  job_salary_period?: string | null;
};

/** JSearch (RapidAPI): aggregated listings from LinkedIn, Indeed, Glassdoor and others. */
export async function searchJSearch(query: string, location: string | null, level?: ExperienceLevel, datePosted: "today" | "3days" | "week" = "week"): Promise<RawJob[]> {
  const key = process.env.RAPIDAPI_KEY;
  if (!key) return [];
  const params = new URLSearchParams({
    query: location ? `${query} in ${location}` : query,
    page: "1",
    num_pages: "1",
    date_posted: datePosted,
  });
  // JSearch can filter by experience itself.
  if (level === "student") params.set("employment_types", "INTERN");
  if (level === "student" || level === "fresher" || level === "0-1") params.set("job_requirements", "no_experience,under_3_years_experience");
  else if (level === "1-3") params.set("job_requirements", "under_3_years_experience,more_than_3_years_experience");
  const res = await fetch(`https://jsearch.p.rapidapi.com/search?${params}`, {
    headers: { "X-RapidAPI-Key": key, "X-RapidAPI-Host": "jsearch.p.rapidapi.com" },
    cache: "no-store",
    signal: AbortSignal.timeout(25_000),
  });
  if (!res.ok) {
    const body = await res.text().catch(() => "");
    let reason = body.slice(0, 200);
    try {
      reason = (JSON.parse(body) as { message?: string }).message ?? reason;
    } catch {
      // not JSON
    }
    console.error("JSearch failed", res.status, reason);
    throw new Error(
      `JSearch (RapidAPI) failed (${res.status}${reason ? `: ${reason}` : ""})${res.status === 403 ? ". Subscribe to the JSearch API on RapidAPI (free plan) for this key." : ""}`,
    );
  }
  const data = (await res.json()) as { data?: JSearchJob[] };
  return (data.data ?? []).map((j) => {
    const salary =
      j.job_min_salary && j.job_max_salary
        ? `${j.job_salary_currency ?? ""} ${j.job_min_salary.toLocaleString()}–${j.job_max_salary.toLocaleString()} ${
            j.job_salary_period ? `per ${j.job_salary_period.toLowerCase()}` : ""
          }`.trim()
        : null;
    return {
      external_id: hashId("j", j.employer_name, j.job_title, j.job_location ?? j.job_city),
      source: "jsearch" as const,
      title: j.job_title,
      company: j.employer_name,
      company_domain: domainFromUrl(j.employer_website),
      location: j.job_location ?? ([j.job_city, j.job_country].filter(Boolean).join(", ") || null),
      remote: Boolean(j.job_is_remote),
      description: j.job_description ?? null,
      apply_url: j.job_apply_link ?? null,
      posted_at: j.job_posted_at_datetime_utc ?? null,
      salary,
    };
  });
}
