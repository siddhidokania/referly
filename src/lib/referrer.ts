import "server-only";
import { promises as dns } from "node:dns";
import { createAdminClient } from "./supabase/admin";
import type { Contact } from "./contacts";
import { verifierName, verifyEmail } from "./verify-email";
import { findEmails } from "./jobs/emails";
import { cacheKey, cleanCompany, compactName, domainMatchesCompany, mentionsCompany, registrableDomain } from "./company-match";
export { cleanCompany, domainMatchesCompany, mentionsCompany, registrableDomain };

/**
 * Free way to find someone to ask for a referral, no Hunter needed:
 *  1. Find the company's email domain (from the job link, or one Google search, cached).
 *  2. Check the domain can receive email (MX record, free DNS lookup).
 *  3. Google-search public LinkedIn profiles of people at the company (via SerpAPI,
 *     no LinkedIn login or scraping) and pick a current employee on the team closest to
 *     the role. Former employees and interns are skipped; recruiters are a fallback.
 *  4. Work out their work email from the company's email pattern, found by searching for
 *     published addresses at that domain (cached), or the most common pattern.
 *  5. If an email verification key is set (see verify-email.ts), check the address before
 *     sending and try the next pattern or person if it would bounce. A pattern that checks
 *     out is saved for the company, so later applies get it right first time.
 *
 * Without a verification key the email is a guess: the app sends to one best guess only
 * and marks it as guessed.
 */

const SERP = "https://serpapi.com/search.json";

type Organic = { title?: string; link?: string; snippet?: string };
type SerpResult = { organic_results?: Organic[]; knowledge_graph?: { website?: string } };

async function serp(q: string, num = 10): Promise<SerpResult | null> {
  const key = process.env.SERPAPI_KEY?.trim();
  if (!key) return null;
  const params = new URLSearchParams({ engine: "google", q, num: String(num), hl: "en", api_key: key });
  const res = await fetch(`${SERP}?${params}`, { cache: "no-store", signal: AbortSignal.timeout(25_000) });
  if (!res.ok) {
    console.error("SerpAPI search failed", res.status);
    return null;
  }
  return (await res.json()) as SerpResult;
}

// Hosts that are job boards, ATS pages or directories, never the company's own email domain.
const NOT_COMPANY =
  /(^|\.)(linkedin|indeed|naukri|glassdoor|ambitionbox|monster|foundit|instahyre|wellfound|angel|cutshort|hirist|iimjobs|shine|timesjobs|internshala|greenhouse|lever|workday|myworkdayjobs|ashbyhq|smartrecruiters|icims|taleo|successfactors|bamboohr|recruitee|workable|jobvite|breezy|zohorecruit|keka|darwinbox|freshteam|google|forms\.gle|gle|wikipedia|crunchbase|zoominfo|bloomberg|facebook|instagram|twitter|x|youtube|justdial|zaubacorp|tofler|economictimes|apna|quikr|simplyhired|ziprecruiter|careerbuilder|dice|builtin|ycombinator|tracxn|owler|rocketreach|signalhire|apollo|lusha|medium|github|reddit|quora)\./i;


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



/** "Razorpay Software Pvt. Ltd." -> "Razorpay Software", for searching. */
const shortName = (company: string) => cleanCompany(company);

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
  if (known) return registrableDomain(known);
  // An apply link on the company's own site; job boards and hiring tools don't count.
  const fromApply = domainFromUrl(applyUrl);
  if (fromApply && domainMatchesCompany(fromApply, company)) return fromApply;
  // Re-check cached domains too: older versions could cache a look-alike company's domain.
  if (cached && domainMatchesCompany(cached, company)) return cached;
  const data = await serp(`${shortName(company)} official website`, 8);
  if (!data) return null;
  const fromKg = domainFromUrl(data.knowledge_graph?.website);
  if (fromKg && domainMatchesCompany(fromKg, company)) return fromKg;
  const candidates = (data.organic_results ?? []).map((r) => domainFromUrl(r.link)).filter((d): d is string => Boolean(d));
  // Only accept a domain that is clearly the company's, so we never email the wrong company.
  return candidates.find((d) => domainMatchesCompany(d, company)) ?? null;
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
const INTERN = /\b(intern|internship|trainee|student|apprentice)\b/i;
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

export function parseProfile(r: Organic, company: string, domain?: string | null): Person | null {
  if (!r.link?.includes("linkedin.com/in/") || !r.title) return null;
  const title = r.title.replace(/\s*[|·]\s*LinkedIn.*$/i, "");
  const [namePart, ...rest] = title.split(/\s+[-–—]\s+/);
  const words = cleanName(namePart ?? "").split(/\s+/).filter((w) => /^[a-z'-]+$/i.test(w));
  if (words.length < 2) return null;
  const text = `${title} ${r.snippet ?? ""}`.toLowerCase();
  const key = cacheKey(company);
  const word = key.split(" ")[0];
  if (!key || !mentionsCompany(text, company, domain)) return null; // must name this exact company
  if (leftCompany(text, word)) return null;
  const position = rest.filter((p) => !p.toLowerCase().includes(word)).join(" - ") || null;
  if (position && INTERN.test(position)) return null;
  return {
    first: words[0].replace(/['-]/g, "").toLowerCase(),
    last: words[words.length - 1].replace(/['-]/g, "").toLowerCase(),
    position,
    linkedin: r.link.split("?")[0],
  };
}

/** "Ex-Acme", "Former engineer at Acme", "Previously: Acme". Only looks near the company name. */
export function leftCompany(text: string, companyWord: string): boolean {
  const w = companyWord.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`\\b(ex[- ]?|former(ly)?|previously|used to work)\\b[^.|·,;]{0,25}\\b${w}`, "i").test(text);
}

export function rankPerson(p: Person, jobTitle: string) {
  const pos = (p.position ?? "").toLowerCase();
  let s = 0;
  const jobWords = jobTitle.toLowerCase().split(/\W+/).filter((w) => w.length > 3 && !["senior", "junior", "lead"].includes(w));
  if (jobWords.some((w) => pos.includes(w))) s += 60; // same team or function as the role
  if (/manager|lead|head/.test(pos)) s += 15;
  if (RECRUITING.test(pos)) s += 25; // can still help, but someone on the team is better
  if (TOO_SENIOR.test(pos)) s -= 40;
  if (!pos) s -= 10;
  return s;
}

async function findPeople(company: string, jobTitle: string, domain: string | null): Promise<Person[]> {
  const name = shortName(company);
  const parse = (data: SerpResult | null) =>
    (data?.organic_results ?? []).map((r) => parseProfile(r, company, domain)).filter((p): p is Person => Boolean(p));

  // Everyone at the company with a public profile. Small companies have only a handful,
  // so don't narrow the search to recruiters or the exact job title.
  let people = parse(await serp(`site:linkedin.com/in "${name}"`, 20));
  // Still nobody: people often list the company website instead of its name.
  if (!people.length && domain) people = parse(await serp(`site:linkedin.com/in "${domain}" OR "${name}" ${domain.split(".")[0]}`, 20));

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

/** Published addresses at the domain found through Google, e.g. "hr@acme.in" in a job post. */
async function searchPublishedEmails(domain: string): Promise<string[]> {
  const data = await serp(`"@${domain}"`, 20);
  if (!data) return [];
  const text = (data.organic_results ?? []).map((r) => `${r.title} ${r.snippet}`).join(" ");
  return findEmails(text).filter((e) => e.endsWith(`@${domain}`));
}

/** Infers the company's email format from published personal addresses. */
function patternFrom(emails: string[]): Pattern | null {
  const locals = emails.map((e) => e.split("@")[0]).filter((l) => !GENERIC.test(l));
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

// ---------- Company website ----------

const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36";

/** Addresses written on the company's own website (home, careers, contact, about pages). */
async function scrapeSite(domain: string): Promise<{ emails: string[]; text: string }> {
  const paths = ["", "/careers", "/career", "/jobs", "/contact", "/contact-us", "/about", "/about-us"];
  const pages = await Promise.all(
    paths.map(async (path) => {
      try {
        const res = await fetch(`https://${domain}${path}`, {
          headers: { "User-Agent": UA, "Accept-Language": "en" },
          redirect: "follow",
          cache: "no-store",
          signal: AbortSignal.timeout(6000),
        });
        if (!res.ok || !(res.headers.get("content-type") ?? "").includes("html")) return "";
        return (await res.text()).slice(0, 400_000);
      } catch {
        return "";
      }
    }),
  );
  const base = domain.split(".")[0];
  const html = pages.join("\n");
  // Keep addresses at the company's domain (or a related one, e.g. acme.co for acme.com).
  const emails = findEmails(html).filter((e) => e.split("@")[1].includes(base));
  const text = html.replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/gi, " ").replace(/<[^>]+>/g, " ").slice(0, 200_000);
  return { emails, text };
}

const HIRING_INBOX = /^(careers?|jobs?|hr|hiring|recruit\w*|talent\w*|people|join\w*|work\w*|resumes?|cv|apply)$/i;
const GENERAL_INBOX = /^(hello|hi|info|contact|team|founders?|connect|enquir\w*|admin)$/i;

/** The best company inbox to send to: careers/HR first, then a general one. */
function pickInbox(emails: string[]): { email: string; kind: "hiring" | "general" } | null {
  const hiring = emails.find((e) => HIRING_INBOX.test(e.split("@")[0]));
  if (hiring) return { email: hiring, kind: "hiring" };
  const general = emails.find((e) => GENERAL_INBOX.test(e.split("@")[0]));
  if (general) return { email: general, kind: "general" };
  return null;
}

// ---------- Main ----------

/** Most addresses checked per apply, to save verification credits. */
const MAX_CHECKS = Number(process.env.MAX_EMAIL_CHECKS ?? 4);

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

  const domain = await findDomain(job.company, job.company_domain, job.apply_url, cached?.domain ?? null);
  if (!domain || !(await acceptsEmail(domain))) {
    console.info("Referrer finder: no email domain for", job.company, domain ?? "(none found)");
    return null;
  }

  const [people, published, site] = await Promise.all([
    findPeople(job.company, job.title, domain),
    cached?.email_pattern && cached.domain === domain ? Promise.resolve([] as string[]) : searchPublishedEmails(domain),
    scrapeSite(domain),
  ]);
  // A domain found only through search must say the company's name on its own site,
  // unless it is exactly the company name (fusionpact.com for "Fusionpact").
  const label = registrableDomain(domain).split(".")[0].replace(/[^a-z0-9]/g, "");
  const fromJob = Boolean(job.company_domain) || domain === domainFromUrl(job.apply_url);
  if (!fromJob && label !== compactName(job.company) && !mentionsCompany(site.text, job.company)) {
    console.info("Referrer finder: rejected", domain, "for", job.company, "(site doesn't name the company)");
    return null;
  }
  const onSite = site.emails;
  const knownEmails = [...new Set([...onSite, ...published])];
  // A cached format only counts for the same domain.
  const cachedPattern = cached?.domain === domain ? ((cached?.email_pattern as Pattern | null) ?? null) : null;
  let pattern = cachedPattern ?? patternFrom(knownEmails);
  console.info(`Referrer finder: ${job.company} -> ${domain}, ${people.length} people, ${knownEmails.length} published emails, pattern ${pattern ?? "unknown"}`);

  const cacheUpdate: { domain?: string; email_pattern?: string } = {};
  if (cached?.domain !== domain) cacheUpdate.domain = domain;
  if (pattern && cached?.email_pattern !== pattern) cacheUpdate.email_pattern = pattern;
  if (Object.keys(cacheUpdate).length) await writeCache(job.company, cacheUpdate).catch(() => {});

  // A careers/HR inbox the company publishes itself. Used when no person is found, or when
  // every guessed personal address would bounce.
  const inbox = pickInbox(knownEmails);
  const inboxContact = (): Contact | null =>
    inbox
      ? {
          email: inbox.email,
          first_name: null,
          last_name: null,
          position: inbox.kind === "hiring" ? "Company careers inbox" : "Company inbox",
          confidence: 90,
          source: "web_search",
          guessed: false,
          inbox: true,
        }
      : null;

  if (!people.length) return inboxContact() ?? (await lastResortInbox(domain));
  pattern = pattern ?? null;

  const name = (x: string) => x[0].toUpperCase() + x.slice(1);
  const toContact = (p: Person, local: string, verified: boolean, confidence: number): Contact => ({
    email: `${local}@${domain}`,
    first_name: name(p.first),
    last_name: name(p.last),
    position: p.position,
    confidence,
    source: "web_search",
    linkedin_url: p.linkedin,
    guessed: !verified,
  });

  // first.last is the most common corporate format when nothing better is known.
  const primary: Pattern = pattern ?? "first.last";
  // Without an email check, a personal address is only a guess and may bounce, which hurts the
  // user's Gmail. Use the company's published inbox instead, or hand the guess to the user to confirm.
  if (!verifierName()) return inboxContact() ?? toContact(people[0], applyPattern(primary, people[0].first, people[0].last), false, pattern ? 60 : 40);

  // Check addresses before sending: best pattern for the top two people first, then other patterns.
  const patterns = [...new Set<Pattern>([primary, "first.last", "first", "flast", "firstlast"])];
  const candidates: { person: Person; pattern: Pattern; local: string }[] = [];
  for (const pt of patterns) {
    for (const person of people.slice(0, 2)) {
      const local = applyPattern(pt, person.first, person.last);
      if (!candidates.some((c) => c.local === local)) candidates.push({ person, pattern: pt, local });
    }
  }
  for (const c of candidates.slice(0, MAX_CHECKS)) {
    const verdict = await verifyEmail(`${c.local}@${domain}`);
    if (verdict === "valid") {
      if (cached?.email_pattern !== c.pattern || !pattern) await writeCache(job.company, { email_pattern: c.pattern }).catch(() => {});
      return toContact(c.person, c.local, true, 95);
    }
    // The company accepts any address, so more checks can't tell us anything.
    if (verdict === "accept_all") return toContact(c.person, c.local, false, 50);
    // The service is down or out of credits: fall back to the best guess.
    if (verdict === "unknown") return toContact(people[0], applyPattern(primary, people[0].first, people[0].last), false, pattern ? 60 : 40);
  }
  // Every address we tried would bounce. Use the company's own inbox, or ask the user.
  return inboxContact();
}

/**
 * Nothing published and no one found: try hr@ and careers@ at the company's domain.
 * Only with an email check key, so we never send to an address that may not exist.
 */
async function lastResortInbox(domain: string): Promise<Contact | null> {
  if (!verifierName()) return null;
  for (const local of ["hr", "careers"]) {
    const verdict = await verifyEmail(`${local}@${domain}`);
    if (verdict === "valid") {
      return {
        email: `${local}@${domain}`,
        first_name: null,
        last_name: null,
        position: "Company careers inbox",
        confidence: 80,
        source: "web_search",
        guessed: false,
        inbox: true,
      };
    }
  }
  return null;
}
