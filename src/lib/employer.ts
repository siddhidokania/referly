/**
 * Working out who is actually hiring.
 *
 * Job sites and fresher-job blogs repost other companies' jobs under their own name:
 * Google Jobs may list "Cisco Hiring 2026: Software Engineer" with the company
 * "codingcircle". Emailing the blog does nothing, so we read the real employer from
 * the title or description, and flag reposts we can't resolve.
 *
 * Plain module (no server-only) so it can be tested on its own.
 */

// Sites that repost jobs. Not a complete list: the title check below catches most others.
const AGGREGATORS =
  /\b(coding ?circle|freshers?world|fresherslive|freshersnow|freshershunt|offcampus ?jobs4u|off ?campus|jobs?4fresher|careerpower|sarkari|naukri|indeed|glassdoor|monster|foundit|shine|timesjobs|internshala|unstop|apna|workindia|jobhai|cutshort|instahyre|hirist|iimjobs|wellfound|angel ?list|linkedin|simplyhired|ziprecruiter|talent\.com|jooble|careerjet|adzuna|jobrapido|jobsora|jora|whatjobs|learncodeonline|geeksforgeeks|prepinsta|placement|job ?blog|recruitment ?portal|job ?portal|jobs? ?alert|career ?guide)\b/i;

// "Cisco Hiring 2026: Software Engineer", "Cisco is hiring ...", "TCS Off Campus Drive ...", "Cisco Recruitment 2026".
// Case-sensitive on purpose: company names start with a capital letter.
const KEYWORD = String.raw`(?:[Hh]iring|HIRING|[Rr]ecruit(?:ment|ing)|[Oo]ff[- ]?[Cc]ampus|[Cc]areers?|[Ii]nternships?|[Ww]alk[- ]?[Ii]ns?|[Ff]reshers?|[Jj]ob [Dd]rive|[Mm]ega [Dd]rive|[Cc]ampus [Dd]rive)`;
const NAME_WORD = String.raw`(?!(?:Off|Campus|Hiring|HIRING|Recruitment|Recruiting|Careers?|Internships?|Walk|Freshers?|Is|Are|Mega|Job|Drive)\b)[A-Z][\w&.'-]*`;
const TITLE_EMPLOYER = [
  new RegExp(String.raw`^\s*(${NAME_WORD}(?:\s+${NAME_WORD}){0,3})\s+(?:[Ii]s\s+|[Aa]re\s+)?${KEYWORD}\b`),
  new RegExp(String.raw`\b(?:at|@)\s+(${NAME_WORD}(?:\s+${NAME_WORD}){0,3})\s*(?:[|,(–—-]|$)`),
];
const NOT_A_COMPANY = /^(we|we're|we are|now|urgent|urgently|immediate|top|best|latest|new|freshers?|it|mnc|startup|remote|work|job|jobs|hiring|software|engineer|developer|the|a|an)$/i;

// "About Cisco:", "Cisco is a global leader ...", "Join Cisco".
const DESC_EMPLOYER = [
  /\b[Aa]bout\s+(?:the\s+company\s*[:-]\s*)?([A-Z][\w&.'-]*(?:\s+[A-Z][\w&.'-]*){0,3})\s*[:\n]/,
  /\b[Cc]ompany(?:\s+[Nn]ame)?\s*[:-]\s*([A-Z][\w&.'-]*(?:\s+[A-Z][\w&.'-]*){0,3})/,
];

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");

/** True if the listed company is a known job site or blog rather than the employer. */
export function looksLikeAggregator(company: string): boolean {
  // Names like "Fusionpact Career" are real employers with a job site's suffix, so a
  // word like "career" alone doesn't count; only names that are nothing but such words do.
  return AGGREGATORS.test(company) || /^\W*(?:\w+\s+)?(?:jobs?|careers?|hiring|freshers?)\s*(?:portal|alerts?|hub|world|live|now|4u|guru|adda|point|bazaar)\W*$/i.test(company);
}

function clean(name: string | undefined): string | null {
  const n = (name ?? "").replace(/\s+(?:pvt|private|ltd|limited|inc|llc)\.?$/i, "").trim();
  if (!n || n.length < 2 || NOT_A_COMPANY.test(n) || NOT_A_COMPANY.test(n.split(/\s+/)[0])) return null;
  return n;
}

export type Employer = {
  /** Who is actually hiring. Same as the listed company when it isn't a repost. */
  name: string;
  /** The listed company was a job site or blog. */
  reposted: boolean;
  /** For a repost: we found the real employer. False means we couldn't tell. */
  resolved: boolean;
  via: string | null;
};

export function resolveEmployer(job: { company: string; title: string; description: string | null }): Employer {
  const listed = job.company.trim();
  const fromTitle = TITLE_EMPLOYER.map((re) => clean(job.title.match(re)?.[1])).find(Boolean) ?? null;
  const aggregator = looksLikeAggregator(listed);

  // The title names a different company than the listing ("Cisco Hiring ..." listed by "codingcircle").
  if (fromTitle && norm(fromTitle) !== norm(listed) && !norm(listed).includes(norm(fromTitle)) && !looksLikeAggregator(fromTitle)) {
    return { name: fromTitle, reposted: true, resolved: true, via: listed };
  }
  if (!aggregator) return { name: listed, reposted: false, resolved: true, via: null };

  const fromDesc = DESC_EMPLOYER.map((re) => clean((job.description ?? "").match(re)?.[1])).find(
    (n) => n && norm(n) !== norm(listed) && !looksLikeAggregator(n),
  );
  if (fromDesc) return { name: fromDesc, reposted: true, resolved: true, via: listed };
  return { name: listed, reposted: true, resolved: false, via: listed };
}

// Inboxes nobody reads for hiring, or that belong to a website's admin.
const GENERIC_LOCAL = /^(contact|contactus|info|hello|hi|hey|support|help|helpdesk|admin|administrator|office|enquir\w*|inquir\w*|sales|marketing|media|press|pr|team|general|feedback|webmaster|editor|editorial|ads|advertise|advertising|partners?|business|billing|accounts?|legal|privacy|abuse|security|noreply|no-reply|newsletter|news|subscribe|connect|social|community)$/i;
const HIRING_LOCAL = /^(careers?|jobs?|hr|hiring|recruit\w*|talent\w*|people|resumes?|cv|apply|join\w*|work\w*|placements?|campus|hr[._-]?\w*|\w*[._-]?hr|\w*[._-]?careers?|\w*[._-]?recruit\w*|\w*[._-]?talent)$/i;

export function isGenericInbox(email: string) {
  return GENERIC_LOCAL.test(email.split("@")[0]);
}
export function isHiringInbox(email: string) {
  return HIRING_LOCAL.test(email.split("@")[0]);
}
