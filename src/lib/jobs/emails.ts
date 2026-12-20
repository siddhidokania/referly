import { isGenericInbox } from "../employer";
import { domainMatchesCompany } from "../company-match";

/**
 * Finds the "send your resume to ..." address in a hiring post.
 *
 * Posts often hide the address from bots ("hr [at] acme [dot] com"), so common
 * spellings are turned back into a normal address first. Only addresses that are
 * really written in the post are returned: nothing is guessed here.
 */

const EMAIL = /[a-z0-9][a-z0-9._%+-]{0,63}@[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)*\.[a-z]{2,24}/gi;

// Addresses that are never a recruiter's inbox.
const IGNORE_LOCAL = /^(no-?reply|do-?not-?reply|notifications?|support|privacy|abuse|webmaster|example|test|name|email|your\.?name)$/i;
const IGNORE_DOMAIN = /(^|\.)(linkedin\.com|licdn\.com|x\.com|twitter\.com|example\.(com|org)|sentry\.io|w3\.org|schema\.org|domain\.com|email\.com|company\.com)$/i;
const FILE_EXT = /\.(png|jpe?g|gif|webp|svg|css|js)$/i;

export function deobfuscate(text: string): string {
  return text
    .replace(/\s*[[({<]\s*(?:at|@)\s*[\])}>]\s*/gi, "@")
    .replace(/\s*[[({<]\s*(?:dot|\.)\s*[\])}>]\s*/gi, ".")
    .replace(/(\w)\s+at\s+(\w[\w-]*)\s+dot\s+(\w{2,24})\b/gi, "$1@$2.$3")
    .replace(/(@[\w-]+)\s+dot\s+(\w{2,24})\b/gi, "$1.$2");
}

export function findEmails(text: string | null | undefined): string[] {
  if (!text) return [];
  const found = deobfuscate(text).match(EMAIL) ?? [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of found) {
    const email = raw.replace(/[._%+-]+$/, "").toLowerCase();
    const [local, domain] = email.split("@");
    if (!local || !domain || IGNORE_LOCAL.test(local) || IGNORE_DOMAIN.test(domain) || FILE_EXT.test(email)) continue;
    if (seen.has(email)) continue;
    seen.add(email);
    out.push(email);
  }
  return out;
}

const HIRING_LOCAL = /^(careers?|jobs?|hr|hiring|recruit\w*|talent\w*|people|resumes?|cv|apply|hr\.\w+)$/i;

/**
 * Picks the address most likely to be the place to send applications:
 * a careers/HR inbox first, then one on the company's own domain, then the first one.
 */
export function pickApplyEmail(emails: string[], company?: string | null, opts: { requireCompanyDomain?: boolean } = {}): string | null {
  emails = emails.filter((e) => isApplyEmailOk(e, company ?? "", opts.requireCompanyDomain ?? false));
  if (!emails.length) return null;
  const hiring = emails.find((e) => HIRING_LOCAL.test(e.split("@")[0]));
  if (hiring) return hiring;
  const word = (company ?? "").toLowerCase().replace(/[^a-z0-9]/g, "").slice(0, 8);
  if (word.length >= 3) {
    const own = emails.find((e) => e.split("@")[1].replace(/[^a-z0-9]/g, "").includes(word));
    if (own) return own;
  }
  return emails[0];
}

const FREE_MAIL = /@(gmail|googlemail|yahoo|outlook|hotmail|live|icloud|proton(mail)?|rediffmail|zoho)\./i;

/**
 * An address we'd send an application to. Never a website's general inbox (contact@, info@,
 * support@). From a job board or blog description it must also be at the employer's own domain,
 * so a blog's "contact@blog.net" is never mistaken for the employer. A recruiter's own Gmail in a
 * LinkedIn/X post is fine.
 */
export function isApplyEmailOk(email: string, company: string, requireCompanyDomain: boolean): boolean {
  if (isGenericInbox(email)) return false;
  const domain = email.split("@")[1] ?? "";
  if (!requireCompanyDomain) return true;
  if (FREE_MAIL.test(email)) return false;
  return Boolean(company) && domainMatchesCompany(domain, company);
}
