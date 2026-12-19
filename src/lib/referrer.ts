import "server-only";
import { promises as dns } from "node:dns";
import { createAdminClient } from "./supabase/admin";
import type { Contact } from "./contacts";

/**
 * Free way to find someone to ask for a referral, no Hunter needed:
 *  1. Find the company's email domain (from the job link, or one Google search, cached).
 *  2. Check the domain can receive email (MX record, free DNS lookup).
 *  3. Google-search public LinkedIn profiles of people at the company (via SerpAPI,
 *     no LinkedIn login or scraping) and pick a recruiter or someone in the same function.
 *  4. Guess their work email from the company's email pattern, found by searching for
 *     published addresses at that domain (cached), or the most common pattern.
 *
 * The email is a guess. It can't be confirmed for free without risking the user's Gmail
 * reputation, so the app sends to one best guess only and marks it as guessed.
 */

const SERP = "https://serpapi.com/search.json";

type Organic = { title?: string; link?: string; snippet?: string };
type SerpResult = { organic_results?: Organic[]; knowledge_graph?: { website?: string } };

async function serp(q: string, num = 10): Promise<SerpResult | null> {
  const key = process.env.SERPAPI_KEY?.trim();
  if (!key) return null;
  const params = new URLSearchParams({ engine: "google", q, num: String(num), hl: "en", api_key: key });
  const res = await fetch(`${SERP}?${params}`, { cache: "no-store" });
  if (!res.ok) {
    console.error("SerpAPI search failed", res.status);
    return null;
  }
  return (await res.json()) as SerpResult;
}

// Hosts that are job boards, ATS pages or directories, never the company's own email domain.
const NOT_COMPANY =
  /(^|\.)(linkedin|indeed|naukri|glassdoor|ambitionbox|monster|foundit|instahyre|wellfound|angel|cutshort|hirist|iimjobs|shine|timesjobs|internshala|greenhouse|lever|workday|myworkdayjobs|ashbyhq|smartrecruiters|icims|taleo|successfactors|bamboohr|recruitee|workable|jobvite|breezy|zohorecruit|keka|darwinbox|freshteam|google|forms\.gle|gle|wikipedia|crunchbase|zoominfo|bloomberg|facebook|instagram|twitter|x|youtube|justdial|zaubacorp|tofler|economictimes|apna|quikr|simplyhired|ziprecruiter|careerbuilder|dice|builtin|ycombinator|tracxn|owler|rocketreach|signalhire|apollo|lusha|medium|github|reddit|quora)\./i;

const MULTI_TLD = /^(co|com|org|net|ac|gov|edu)$/;

/** acme.co.in from careers.acme.co.in; acme.com from jobs.acme.com. */
export function registrableDomain(host: string): string {
  const parts = host.toLowerCase().replace(/^www\./, "").split(".");
  if (parts.length <= 2) return parts.join(".");
  const tld = parts[parts.length - 1];
  const sld = parts[parts.length - 2];
  const take = tld.length === 2 && MULTI_TLD.test(sld) ? 3 : 2;
  return parts.slice(-take).join(".");
}

function domainFromUrl(url: string | null | undefined): string | null {
  if (!url) return null;
  try {
    const host = new URL(url).hostname;
    if (NOT_COMPANY.test(host + ".")) return null;
    return registrableDomain(host);
  } catch {
    return null;
  }
}

const cacheKey = (company: string) => company.toLowerCase().replace(/\b(pvt|private|ltd|limited|inc|llc|llp|corp|corporation|technologies|technology|solutions|labs)\b\.?/g, "").replace(/[^a-z0-9]+/g, " ").trim();

/** "Razorpay Software Pvt. Ltd." -> "Razorpay Software", for searching. */
const shortName = (company: string) =>
  company.replace(/[,.]?\s*\b(pvt|private|ltd|limited|inc|llc|llp|corp|corporation)\b\.?/gi, "").trim() || company;

async function readCache(company: string) {
  const { data } = await createAdminClient().from("company_cache").select("domain, email_pattern").eq("key", cacheKey(company)).maybeSingle();
  return data as { domain: string | null; email_pattern: string | null } | null;
}

async function writeCache(company: string, patch: { domain?: string | null; email_pattern?: string | null }) {
  await createAdminClient()
    .from("company_cache")
    .upsert({ key: cacheKey(company), ...patch, updated_at: new Date().toISOString() });
}

async function findDomain(company: string, known: string | null, applyUrl: string | null, cached: string | null) {
  const direct = known ? registrableDomain(known) : domainFromUrl(applyUrl);
  if (direct) return direct;
  if (cached) return cached;
  const data = await serp(`${shortName(company)} official website`, 8);
  if (!data) return null;
  const fromKg = domainFromUrl(data.knowledge_graph?.website);
  if (fromKg) return fromKg;
  const first = cacheKey(company).split(" ")[0] ?? "";
  // Prefer a result whose domain contains the company's first word.
  const candidates = (data.organic_results ?? []).map((r) => domainFromUrl(r.link)).filter((d): d is string => Boolean(d));
  return candidates.find((d) => first.length > 2 && d.includes(first)) ?? candidates[0] ?? null;
}

async function acceptsEmail(domain: string): Promise<boolean> {
  try {
    const mx = await dns.resolveMx(domain);
    return mx.length > 0;
  } catch {
    return false;
  }
}

// ---------- People ----------

type Person = { first: string; last: string; position: string | null; linkedin: string };

const RECRUITING = /recruit|talent|hiring|people|\bhr\b|human resources|acquisition/i;
const TOO_SENIOR = /\b(ceo|cto|cfo|coo|founder|co-founder|chairman|president|managing director)\b/i;

function cleanName(s: string) {
  return s
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/\(.*?\)|,.*$/g, "")
    .replace(/\b(dr|mr|mrs|ms|er)\.?\s+/i, "")
    .trim();
}

/** "Priya Sharma - Senior Recruiter - Acme | LinkedIn" -> person. */
export function parseProfile(r: Organic, company: string): Person | null {
  if (!r.link?.includes("linkedin.com/in/") || !r.title) return null;
  const title = r.title.replace(/\s*[|·]\s*LinkedIn.*$/i, "");
  const [namePart, ...rest] = title.split(/\s+[-–—]\s+/);
  const words = cleanName(namePart ?? "").split(/\s+/).filter((w) => /^[a-z'-]+$/i.test(w));
  if (words.length < 2) return null;
  const text = `${title} ${r.snippet ?? ""}`.toLowerCase();
  const key = cacheKey(company);
  if (!key || !text.includes(key.split(" ")[0])) return null; // must mention the company
  const position = rest.filter((p) => !p.toLowerCase().includes(key.split(" ")[0])).join(" - ") || null;
  return {
    first: words[0].replace(/['-]/g, "").toLowerCase(),
    last: words[words.length - 1].replace(/['-]/g, "").toLowerCase(),
    position,
    linkedin: r.link.split("?")[0],
  };
}

export function rankPerson(p: Person, jobTitle: string) {
  const pos = (p.position ?? "").toLowerCase();
  let s = 0;
  if (RECRUITING.test(pos)) s += 60;
  const jobWords = jobTitle.toLowerCase().split(/\W+/).filter((w) => w.length > 3 && !["senior", "junior", "lead"].includes(w));
  if (jobWords.some((w) => pos.includes(w))) s += 40;
  if (/manager|lead|head/.test(pos)) s += 10;
  if (TOO_SENIOR.test(pos)) s -= 40;
  if (!pos) s -= 10;
  return s;
}

async function findPeople(company: string, jobTitle: string): Promise<Person[]> {
  const role = jobTitle.split(/[,(/|-]/)[0].trim();
  const q = `site:linkedin.com/in "${shortName(company)}" ("recruiter" OR "talent acquisition" OR "${role}")`;
  const data = await serp(q, 20);
  const people = (data?.organic_results ?? []).map((r) => parseProfile(r, company)).filter((p): p is Person => Boolean(p));
  const seen = new Set<string>();
  return people
    .filter((p) => (seen.has(p.linkedin) ? false : (seen.add(p.linkedin), true)))
    .sort((a, b) => rankPerson(b, jobTitle) - rankPerson(a, jobTitle));
}

// ---------- Email pattern ----------

export type Pattern = "first.last" | "first" | "firstlast" | "flast" | "first_last" | "f.last" | "firstl";

function applyPattern(p: Pattern, first: string, last: string): string {
  switch (p) {
    case "first":
      return first;
    case "firstlast":
      return first + last;
    case "flast":
      return first[0] + last;
    case "first_last":
      return `${first}_${last}`;
    case "f.last":
      return `${first[0]}.${last}`;
    case "firstl":
      return first + last[0];
    default:
      return `${first}.${last}`;
  }
}

const GENERIC = /^(info|hello|contact|careers|career|jobs|hr|support|sales|admin|team|press|media|privacy|legal|help|hiring|recruit|talent|noreply|no-reply|office|enquiry|enquiries|marketing|billing|security|abuse|partners|investors)/i;

/** Looks for published addresses at the domain and infers the pattern. */
async function detectPattern(domain: string): Promise<Pattern | null> {
  const data = await serp(`"@${domain}" email`, 20);
  if (!data) return null;
  const text = (data.organic_results ?? []).map((r) => `${r.title} ${r.snippet}`).join(" ");
  const re = new RegExp(`([a-z0-9._-]+)@${domain.replace(/\./g, "\\.")}`, "gi");
  const locals = [...text.matchAll(re)].map((m) => m[1].toLowerCase()).filter((l) => !GENERIC.test(l));
  if (!locals.length) return null;
  const votes: Record<string, number> = {};
  for (const l of locals) {
    const p: Pattern = /^[a-z]\.[a-z]{2,}$/.test(l)
      ? "f.last"
      : /^[a-z]{2,}\.[a-z]{2,}$/.test(l)
        ? "first.last"
        : /^[a-z]+_[a-z]+$/.test(l)
          ? "first_last"
          : /^[a-z]{2,}$/.test(l) && l.length <= 7
            ? "first"
            : "first.last";
    votes[p] = (votes[p] ?? 0) + 1;
  }
  return Object.entries(votes).sort((a, b) => b[1] - a[1])[0][0] as Pattern;
}

// ---------- Main ----------

export function freeFinderEnabled() {
  return Boolean(process.env.SERPAPI_KEY?.trim());
}

export async function findContactFree(job: {
  company: string;
  company_domain: string | null;
  apply_url: string | null;
  title: string;
}): Promise<Contact | null> {
  if (!freeFinderEnabled()) return null;
  const cached = await readCache(job.company).catch(() => null);

  const [domain, people] = await Promise.all([
    findDomain(job.company, job.company_domain, job.apply_url, cached?.domain ?? null),
    findPeople(job.company, job.title),
  ]);
  if (!domain || !people.length) return null;
  if (!(await acceptsEmail(domain))) return null;

  let pattern = (cached?.email_pattern as Pattern | null) ?? null;
  if (!pattern) {
    pattern = (await detectPattern(domain)) ?? null;
  }
  const cacheUpdate: { domain?: string; email_pattern?: string } = {};
  if (cached?.domain !== domain) cacheUpdate.domain = domain;
  if (pattern && cached?.email_pattern !== pattern) cacheUpdate.email_pattern = pattern;
  if (Object.keys(cacheUpdate).length) await writeCache(job.company, cacheUpdate).catch(() => {});

  const best = people[0];
  // first.last is the most common corporate format when nothing better is known.
  const local = applyPattern(pattern ?? "first.last", best.first, best.last);
  const name = (s: string) => s[0].toUpperCase() + s.slice(1);
  return {
    email: `${local}@${domain}`,
    first_name: name(best.first),
    last_name: name(best.last),
    position: best.position,
    confidence: pattern ? 60 : 40,
    source: "web_search",
    linkedin_url: best.linkedin,
    guessed: true,
  };
}
