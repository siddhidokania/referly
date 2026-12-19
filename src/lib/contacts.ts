import "server-only";
import { findContactFree } from "./referrer";

export type Contact = {
  email: string;
  first_name: string | null;
  last_name: string | null;
  position: string | null;
  confidence: number;
  source: "hunter" | "web_search" | "manual" | "job_post";
  linkedin_url?: string | null;
  /** True when the address is a pattern guess that wasn't verified. */
  guessed?: boolean;
  /** A company inbox (careers@, hr@, hello@) rather than a person: gets an application, not a referral ask. */
  inbox?: boolean;
};

type HunterEmail = {
  value: string;
  type: "personal" | "generic";
  confidence: number;
  first_name: string | null;
  last_name: string | null;
  position: string | null;
  seniority: string | null;
  department: string | null;
};

const RECRUITING = /recruit|talent|hiring|people|hr\b|human resources|acquisition/i;

function rank(e: HunterEmail, jobTitle: string): number {
  let s = e.confidence;
  const pos = e.position ?? "";
  if (RECRUITING.test(pos) || e.department === "hr") s += 60;
  const jobWords = jobTitle.toLowerCase().split(/\W+/).filter((w) => w.length > 3);
  if (jobWords.some((w) => pos.toLowerCase().includes(w))) s += 40; // same function as the role
  if (e.department === "it" && /engineer|developer|software|data|devops/i.test(jobTitle)) s += 25;
  if (e.seniority === "senior") s += 10;
  if (e.seniority === "executive") s -= 10; // founders/CEOs at big companies rarely reply
  if (e.type === "generic") s -= 80;
  return s;
}

export function hunterEnabled() {
  return Boolean(process.env.HUNTER_API_KEY?.trim());
}

/**
 * Finds the best person at a company to ask for a referral:
 * Hunter.io when HUNTER_API_KEY is set (verified emails), otherwise the free
 * web-search finder (public LinkedIn profiles + email pattern guess).
 */
export async function findContact(job: {
  company: string;
  company_domain: string | null;
  apply_url: string | null;
  title: string;
}): Promise<Contact | null> {
  if (hunterEnabled()) {
    const c = await findContactHunter(job.company, job.company_domain, job.title).catch(() => null);
    if (c) return c;
  }
  return findContactFree(job).catch((e) => {
    console.error("Free contact finder failed", e);
    return null;
  });
}

async function findContactHunter(company: string, domain: string | null, jobTitle: string): Promise<Contact | null> {
  const key = process.env.HUNTER_API_KEY?.trim();
  if (!key) return null; // Hunter is optional: the user types the contact's email instead.

  const params = new URLSearchParams({ limit: "10", type: "personal", api_key: key });
  if (domain) params.set("domain", domain);
  else params.set("company", company);

  const res = await fetch(`https://api.hunter.io/v2/domain-search?${params}`, { cache: "no-store" });
  if (!res.ok) {
    console.error("Hunter domain-search failed", res.status);
    return null;
  }
  const data = (await res.json()) as { data?: { emails?: HunterEmail[] } };
  const emails = (data.data?.emails ?? []).filter((e) => e.value && e.confidence >= 70);
  if (!emails.length) return null;

  const sorted = emails.sort((a, b) => rank(b, jobTitle) - rank(a, jobTitle));
  for (const e of sorted.slice(0, 3)) {
    if (await isDeliverable(e.value, key)) {
      return {
        email: e.value,
        first_name: e.first_name,
        last_name: e.last_name,
        position: e.position,
        confidence: e.confidence,
        source: "hunter",
      };
    }
  }
  return null;
}

async function isDeliverable(email: string, key: string): Promise<boolean> {
  const params = new URLSearchParams({ email, api_key: key });
  const res = await fetch(`https://api.hunter.io/v2/email-verifier?${params}`, { cache: "no-store" });
  if (!res.ok) return true; // verifier down: fall back to Hunter's confidence score
  const data = (await res.json()) as { data?: { status?: string } };
  return ["valid", "accept_all", "webmail"].includes(data.data?.status ?? "");
}
