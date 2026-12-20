import "server-only";
import type { RawJob } from "../types";
import { hashId } from "./util";

/**
 * Company career pages that publish their open roles as public JSON (Greenhouse, Lever, Ashby).
 * These are official feeds meant to be read by anyone, carry exact publish times, and cost nothing,
 * so the collector reads them on every run. A new role shows up here within minutes of going live.
 *
 * Add more companies with ATS_BOARDS in .env.local, e.g.
 *   ATS_BOARDS=greenhouse:groww,lever:cred,ashby:sarvam
 * The board name is the last part of the company's careers URL
 * (boards.greenhouse.io/<name>, jobs.lever.co/<name>, jobs.ashbyhq.com/<name>).
 */

export type AtsKind = "greenhouse" | "lever" | "ashby";
export type AtsBoard = { kind: AtsKind; name: string };

/** A small starting list, each checked to return live roles in Dec 2026. */
const DEFAULT_BOARDS: AtsBoard[] = [
  { kind: "greenhouse", name: "razorpaysoftwareprivatelimited" },
  { kind: "greenhouse", name: "groww" },
  { kind: "lever", name: "cred" },
  { kind: "lever", name: "meesho" },
  { kind: "ashby", name: "sarvam" },
];

export function atsBoards(): AtsBoard[] {
  const extra = (process.env.ATS_BOARDS ?? "")
    .split(/[,\s]+/)
    .map((s) => s.trim())
    .filter(Boolean)
    .flatMap((s) => {
      const [kind, name] = s.split(":");
      return (kind === "greenhouse" || kind === "lever" || kind === "ashby") && name ? [{ kind, name } as AtsBoard] : [];
    });
  const seen = new Set<string>();
  return [...DEFAULT_BOARDS, ...extra].filter((b) => {
    const k = `${b.kind}:${b.name.toLowerCase()}`;
    return seen.has(k) ? false : (seen.add(k), true);
  });
}

const stripHtml = (html: string) =>
  html
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, "&")
    .replace(/<(br|\/p|\/li|\/h\d)[^>]*>/gi, "\n")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/[ \t]+/g, " ")
    .replace(/\n\s*\n+/g, "\n")
    .trim();

const prettyCompany = (name: string) =>
  name
    .replace(/softwareprivatelimited|privatelimited|technologies$/i, "")
    .replace(/[-_]/g, " ")
    .replace(/\b\w/g, (c) => c.toUpperCase())
    .trim();

async function getJson<T>(url: string): Promise<T> {
  const res = await fetch(url, { cache: "no-store", signal: AbortSignal.timeout(20_000), headers: { Accept: "application/json" } });
  if (!res.ok) throw new Error(`${url} answered ${res.status}`);
  return (await res.json()) as T;
}

type GreenhouseJob = {
  id: number;
  title: string;
  absolute_url: string;
  updated_at?: string;
  first_published?: string | null;
  company_name?: string;
  location?: { name?: string };
  content?: string;
};

type LeverPosting = {
  id: string;
  text: string;
  hostedUrl: string;
  applyUrl?: string;
  createdAt?: number;
  workplaceType?: string;
  descriptionPlain?: string;
  additionalPlain?: string;
  categories?: { location?: string; commitment?: string; allLocations?: string[] };
};

type AshbyJob = {
  id: string;
  title: string;
  location?: string;
  isRemote?: boolean;
  workplaceType?: string;
  publishedAt?: string;
  jobUrl?: string;
  applyUrl?: string;
  isListed?: boolean;
  employmentType?: string;
  descriptionPlain?: string;
};

export async function fetchBoard(board: AtsBoard): Promise<RawJob[]> {
  const company = prettyCompany(board.name);
  if (board.kind === "greenhouse") {
    const data = await getJson<{ jobs?: GreenhouseJob[] }>(
      `https://boards-api.greenhouse.io/v1/boards/${encodeURIComponent(board.name)}/jobs?content=true`,
    );
    return (data.jobs ?? []).map((j) => ({
      external_id: hashId("gh", board.name, String(j.id)),
      source: "company_site" as const,
      title: j.title,
      company: j.company_name || company,
      company_domain: null,
      location: j.location?.name ?? null,
      remote: /remote/i.test(j.location?.name ?? ""),
      description: j.content ? stripHtml(j.content).slice(0, 8000) : null,
      apply_url: j.absolute_url,
      posted_at: j.first_published ?? j.updated_at ?? null,
      salary: null,
    }));
  }
  if (board.kind === "lever") {
    const data = await getJson<LeverPosting[]>(`https://api.lever.co/v0/postings/${encodeURIComponent(board.name)}?mode=json`);
    return (Array.isArray(data) ? data : []).map((p) => ({
      external_id: hashId("lv", board.name, p.id),
      source: "company_site" as const,
      title: p.text,
      company,
      company_domain: null,
      location: p.categories?.location ?? p.categories?.allLocations?.join(", ") ?? null,
      remote: p.workplaceType === "remote" || /remote/i.test(p.categories?.location ?? ""),
      description: [p.descriptionPlain, p.additionalPlain].filter(Boolean).join("\n").slice(0, 8000) || null,
      apply_url: p.hostedUrl ?? p.applyUrl ?? null,
      posted_at: p.createdAt ? new Date(p.createdAt).toISOString() : null,
      salary: null,
    }));
  }
  const data = await getJson<{ jobs?: AshbyJob[] }>(`https://api.ashbyhq.com/posting-api/job-board/${encodeURIComponent(board.name)}`);
  return (data.jobs ?? [])
    .filter((j) => j.isListed !== false)
    .map((j) => ({
      external_id: hashId("ab", board.name, j.id),
      source: "company_site" as const,
      title: j.title,
      company,
      company_domain: null,
      location: j.location ?? null,
      remote: Boolean(j.isRemote) || j.workplaceType === "Remote",
      description: j.descriptionPlain?.slice(0, 8000) ?? null,
      apply_url: j.jobUrl ?? j.applyUrl ?? null,
      posted_at: j.publishedAt ?? null,
      salary: null,
    }));
}

/** Countries/places a role must mention to be kept (or be remote). Set INGEST_PLACES to change. */
function places(): string[] {
  return (process.env.INGEST_PLACES ?? "India,Bengaluru,Bangalore,Mumbai,Delhi,Gurgaon,Gurugram,Noida,Hyderabad,Pune,Chennai,Kolkata,Ahmedabad,Jaipur")
    .split(",")
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
}

/** Every role from every board, kept only if it is in India (or remote) and was published in the last `maxDays`. */
export async function companySiteJobs(maxDays = 14): Promise<{ jobs: RawJob[]; warnings: string[] }> {
  const boards = atsBoards();
  const results = await Promise.allSettled(boards.map(fetchBoard));
  const where = places();
  const cutoff = Date.now() - maxDays * 864e5;
  const jobs = results
    .flatMap((r) => (r.status === "fulfilled" ? r.value : []))
    .filter((j) => !j.posted_at || new Date(j.posted_at).getTime() >= cutoff)
    .filter((j) => j.remote || !j.location || where.some((p) => j.location!.toLowerCase().includes(p)));
  const warnings = results.flatMap((r, i) =>
    r.status === "rejected" ? [`${boards[i].kind}:${boards[i].name} could not be read (${r.reason instanceof Error ? r.reason.message : r.reason})`] : [],
  );
  return { jobs, warnings };
}
