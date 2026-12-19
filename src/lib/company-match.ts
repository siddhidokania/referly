/**
 * Matching a job's company name to a website domain and to LinkedIn profiles.
 * Plain module (no server-only) so it can be tested on its own.
 */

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

/**
 * Job sites often show the company as "Fusionpact Career", "Acme Careers", "Acme Hiring" or
 * "Acme Pvt. Ltd.". Searching for that exact name finds nobody, so strip those words.
 */
export function cleanCompany(company: string): string {
  const cleaned = company
    .replace(/[|•·].*$/, "")
    .replace(/\b(careers?|jobs?|hiring|recruitment|recruiting|talent acquisition|india)\b\.?/gi, " ")
    .replace(/[,.]?\s*\b(pvt|private|ltd|limited|inc|llc|llp|corp|corporation|co)\b\.?/gi, " ")
    .replace(/\s+/g, " ")
    .trim();
  return cleaned || company.trim();
}

export const cacheKey = (company: string) => cleanCompany(company).toLowerCase().replace(/\b(pvt|private|ltd|limited|inc|llc|llp|corp|corporation|technologies|technology|solutions|labs)\b\.?/g, "").replace(/[^a-z0-9]+/g, " ").trim();

// Words a company's domain may add to its name: acme → acmelabs.com, getacme.in, acmehq.com.
const DOMAIN_EXTRA = /^(get|try|use|join|go|hey|the|my)?(?:<name>)(labs?|tech|technologies|hq|app|ai|io|inc|india|global|software|solutions|group|co|digital|systems|studio|works|team|careers|jobs)?$/;

const GENERIC_WORDS = /(software|technologies|technology|tech|labs?|solutions|systems|services|digital|ventures|group|global|infotech|consulting|studios?)$/;

/** "Fusionpact Career" → "fusionpact"; "Ethereal Labs" → "ethereallabs". */
export const compactName = (company: string) => cleanCompany(company).toLowerCase().replace(/[^a-z0-9]/g, "");

/**
 * True only when a domain is clearly the company's: its main label is the company name,
 * optionally with a common prefix/suffix ("getacme", "acmehq"), or the name minus a generic
 * last word ("razorpay" for "Razorpay Software"). "ethereallabradors.com" is not "Ethereal Labs".
 */
export function domainMatchesCompany(domain: string, company: string): boolean {
  const label = registrableDomain(domain).split(".")[0].replace(/[^a-z0-9]/g, "");
  const full = compactName(company);
  if (!label || full.length < 2) return false;
  if (label === full) return true;
  const words = cleanCompany(company).toLowerCase().split(/\s+/).filter(Boolean);
  if (words.length >= 3 && label === words.map((w) => w[0]).join("")) return true; // tcs.com
  if (full.length >= 3 && new RegExp(DOMAIN_EXTRA.source.replace("<name>", full)).test(label)) return true;
  // Name minus a generic last word: razorpay.com for "Razorpay Software".
  if (words.length >= 2 && GENERIC_WORDS.test(words[words.length - 1])) {
    const base = words.slice(0, -1).join("").replace(/[^a-z0-9]/g, "");
    if (base.length >= 4 && (label === base || new RegExp(DOMAIN_EXTRA.source.replace("<name>", base)).test(label))) return true;
  }
  return false;
}

/**
 * The text names this exact company: its full name as whole words ("ethereal labs", never
 * just "ethereal"), or its website. Stops people at look-alike companies being picked.
 */
export function mentionsCompany(text: string, company: string, domain?: string | null): boolean {
  const t = text.toLowerCase();
  if (domain && t.includes(domain.toLowerCase())) return true;
  const name = cleanCompany(company).toLowerCase().trim();
  if (name.length < 2) return false;
  const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/\s+/g, "[\\s-]*");
  return new RegExp(`(^|[^a-z0-9])${escaped}($|[^a-z0-9])`, "i").test(t);
}
