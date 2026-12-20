import "server-only";
import type { RawJob } from "../types";
import { postsToJobs, type PostHit } from "./posts";

/**
 * Minutes-fresh LinkedIn hiring posts, the way Hopin finds "hidden jobs".
 *
 * LinkedIn has no public API for searching posts, so this uses an Apify actor that searches
 * public LinkedIn posts sorted by newest, limited to the last hour. Optional: only runs when
 * APIFY_TOKEN is set. Apify's free plan gives $5 of usage a month with no card, which is about
 * 2,500 posts with the default actor. Each run costs about APIFY_MAX_POSTS posts.
 *
 * APIFY_TOKEN        your Apify API token (console.apify.com > Settings > API & Integrations)
 * APIFY_ACTOR        actor to run (default harvestapi~linkedin-post-search)
 * APIFY_MAX_POSTS    posts per run (default 4, keeps a run every hour inside the free $5)
 */

type ApifyPost = {
  content?: string;
  linkedinUrl?: string;
  url?: string;
  author?: { name?: string; info?: string };
  postedAt?: { date?: string; timestamp?: number } | string;
};

export function apifyConfigured() {
  return Boolean(process.env.APIFY_TOKEN?.trim());
}

/** One search for "hiring" posts about any of the given roles, newest first, posted in the last hour. */
export async function linkedinPostsViaApify(roles: string[], location: string | null): Promise<RawJob[]> {
  const token = process.env.APIFY_TOKEN?.trim();
  if (!token || !roles.length) return [];
  const actor = process.env.APIFY_ACTOR?.trim() || "harvestapi~linkedin-post-search";
  const maxPosts = Math.max(1, Number(process.env.APIFY_MAX_POSTS ?? 4));
  const where = location ? ` ${location}` : "";
  const searchQueries = roles.slice(0, 3).map((r) => `hiring ${r}${where}`.slice(0, 450));

  const res = await fetch(`https://api.apify.com/v2/acts/${actor}/run-sync-get-dataset-items?token=${encodeURIComponent(token)}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ searchQueries, postedLimit: "1h", sortBy: "date", maxPosts }),
    cache: "no-store",
    signal: AbortSignal.timeout(120_000),
  });
  if (!res.ok) {
    const body = (await res.text().catch(() => "")).slice(0, 200);
    throw new Error(`Apify LinkedIn posts failed (${res.status}${body ? `: ${body}` : ""})`);
  }
  const items = (await res.json()) as ApifyPost[];
  const seen = new Set<string>();
  const hits: PostHit[] = [];
  for (const p of Array.isArray(items) ? items : []) {
    const link = p.linkedinUrl ?? p.url;
    const text = (p.content ?? "").trim();
    if (!link || !text || seen.has(link)) continue;
    seen.add(link);
    const posted = typeof p.postedAt === "string" ? p.postedAt : p.postedAt?.date ?? (p.postedAt?.timestamp ? new Date(p.postedAt.timestamp).toISOString() : null);
    const name = p.author?.name?.trim() || null;
    hits.push({
      title: `${name ?? "Someone"} on LinkedIn: ${text.slice(0, 100)}`,
      link,
      text,
      postedAt: posted,
      poster: name,
    });
  }
  return postsToJobs(hits, null, location);
}
