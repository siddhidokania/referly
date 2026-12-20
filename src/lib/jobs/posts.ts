import "server-only";
import type { RawJob } from "../types";
import { extractHiringPosts } from "../ai";
import { searchSocialPosts, type SearchHit } from "./serpapi";
import { findEmails, pickApplyEmail } from "./emails";
import { hashId, relativeToDate } from "./util";

/**
 * Jobs that people post on LinkedIn and X instead of job boards.
 *
 * Many of these posts say "send your resume to hr@company.com". When they do, we keep
 * that address so Apply can email the person who posted the job directly, from the
 * user's Gmail, with the resume attached.
 *
 * Found through Google search (SerpAPI). We never log in to LinkedIn or X.
 */

const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36";

function decodeEntities(s: string) {
  return s
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
    .replace(/&quot;/g, '"')
    .replace(/&apos;|&#39;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&");
}

/**
 * The full text of a public post. Google's snippet is cut short, and the email
 * address is often at the end. Public LinkedIn post pages carry the text in their
 * meta tags. Best effort: returns null when the page can't be read.
 */
export async function fetchPostText(url: string, timeoutMs = 5000): Promise<string | null> {
  if (!/linkedin\.com\/posts\//i.test(url)) return null;
  try {
    const res = await fetch(url, {
      headers: { "User-Agent": UA, "Accept-Language": "en" },
      redirect: "follow",
      cache: "no-store",
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!res.ok) return null;
    const html = (await res.text()).slice(0, 600_000);
    const fromLd = html.match(/"articleBody"\s*:\s*"((?:[^"\\]|\\.)*)"/)?.[1];
    if (fromLd) {
      try {
        return JSON.parse(`"${fromLd}"`) as string;
      } catch {
        // fall through to the meta tags
      }
    }
    const meta =
      html.match(/<meta[^>]+property="og:description"[^>]+content="([^"]*)"/i)?.[1] ??
      html.match(/<meta[^>]+name="description"[^>]+content="([^"]*)"/i)?.[1];
    return meta ? decodeEntities(meta) : null;
  } catch {
    return null;
  }
}

/** "Priya Sharma on LinkedIn: We're hiring..." -> "Priya Sharma". */
export function posterName(hit: Pick<SearchHit, "title" | "link">): string | null {
  const t = hit.title ?? "";
  const m =
    t.match(/^(.{3,60}?)\s+on LinkedIn\b/i) ??
    t.match(/^(.{3,60}?)\s+(?:posted|shared)\s+on the topic\b/i) ??
    t.match(/^(.{3,60}?)\s+on X\b/i) ??
    t.match(/^(.{3,60}?)\s+\(@\w+\)/);
  const name = m?.[1]?.replace(/[#|:].*$/, "").trim();
  if (!name || /hiring|linkedin|job/i.test(name)) return null;
  return name;
}

async function enrich(hits: SearchHit[]): Promise<(SearchHit & { text: string })[]> {
  return Promise.all(
    hits.map(async (h) => {
      const full = await fetchPostText(h.link);
      const text = full && full.length > (h.snippet?.length ?? 0) ? full : h.snippet ?? "";
      return { ...h, text };
    }),
  );
}

/** Hiring posts for one role from LinkedIn and X, with the recruiter's email when the post gives one. */
export async function socialPostJobs(role: string, location: string | null, freshness: "day" | "week" = "week"): Promise<RawJob[]> {
  const raw = await searchSocialPosts(role, location, freshness); // throws only if every search failed
  if (!raw.length) return [];
  const hits = await enrich(raw.slice(0, 30));
  return postsToJobs(hits, role, location);
}

export type PostHit = { title: string; link: string; text: string; snippet?: string; date?: string; postedAt?: string | null; poster?: string | null };

/** Turns public posts into jobs: keeps real job openings, and the apply email only when it's written in the post. */
export async function postsToJobs(hits: PostHit[], role: string | null, location: string | null): Promise<RawJob[]> {
  if (!hits.length) return [];
  const posts = await extractHiringPosts(hits.map((h) => ({ title: h.title, snippet: h.text, link: h.link }))).catch(() => []);

  return posts
    .filter((p) => p.is_job_opening && p.company && hits[p.index] && (p.role || role))
    .map((p) => {
      const hit = hits[p.index];
      const isX = /(^|\.)(x|twitter)\.com\//i.test(hit.link);
      // Only an address that is really written in the post. The AI's answer is never trusted on its own.
      const apply_email = pickApplyEmail(findEmails(`${hit.title} ${hit.text}`), p.company);
      return {
        external_id: hashId(isX ? "x" : "l", hit.link),
        source: isX ? ("x_post" as const) : ("linkedin_post" as const),
        title: p.role || role || "",
        company: p.company,
        company_domain: null,
        location: p.location || location,
        remote: p.remote,
        description: hit.text || hit.snippet || null,
        apply_url: hit.link,
        posted_at: hit.postedAt ?? relativeToDate(hit.date),
        salary: null,
        apply_email,
        poster_name: hit.poster ?? posterName(hit),
      };
    });
}
