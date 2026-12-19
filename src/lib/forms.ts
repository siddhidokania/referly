import "server-only";
import { z } from "zod";
import type { FormStatus, Job, Profile } from "./types";
import { aiProvider, generateJson } from "./llm";

/**
 * Application forms.
 *
 * Google Forms are public pages whose questions can be read and submitted without a browser.
 * We read the questions, answer them from the user's profile (with AI when a key is set),
 * and either submit the form or, when something is missing (a required question we can't
 * answer truthfully, a file upload, a sign-in wall), hand the user a link with every answer
 * we know already filled in so they only need to check it and press Submit.
 *
 * Other application pages (LinkedIn Easy Apply, Naukri, Workday, Greenhouse, Lever, ...) need
 * a login, a captcha or a real browser, so we can't submit them for the user. They get a
 * "needs your click" notification with the link instead.
 */

export type FormResult = { status: FormStatus; url: string | null; note: string | null };

const FORM_URL = /https?:\/\/(?:docs\.google\.com\/forms\/[^\s)"'<>\]]+|forms\.gle\/[A-Za-z0-9_-]+)/i;

export function findGoogleFormUrl(job: Pick<Job, "apply_url" | "description">): string | null {
  return `${job.apply_url ?? ""} ${job.description ?? ""}`.match(FORM_URL)?.[0] ?? null;
}

const PORTALS: [RegExp, string][] = [
  [/linkedin\.com/i, "LinkedIn"],
  [/naukri\.com/i, "Naukri"],
  [/indeed\./i, "Indeed"],
  [/myworkdayjobs|workday/i, "Workday"],
  [/greenhouse\.io/i, "Greenhouse"],
  [/lever\.co/i, "Lever"],
  [/ashbyhq/i, "Ashby"],
  [/smartrecruiters/i, "SmartRecruiters"],
  [/instahyre|wellfound|cutshort|foundit|internshala|glassdoor/i, "the job site"],
];

/** Runs the form step for one job. Never throws. */
export async function handleApplicationForm(job: Pick<Job, "apply_url" | "description" | "title" | "company">, profile: Profile, resumeLink: string | null): Promise<FormResult> {
  const formUrl = findGoogleFormUrl(job);
  if (formUrl) {
    try {
      return await fillGoogleForm(formUrl, job, profile, resumeLink);
    } catch (e) {
      console.error("Google Form step failed", e);
      return { status: "needs_click", url: formUrl, note: "We couldn't read this Google Form. Open it to apply." };
    }
  }
  if (!job.apply_url) return { status: "none", url: null, note: null };
  const portal = PORTALS.find(([re]) => re.test(job.apply_url!))?.[1];
  return {
    status: "needs_click",
    url: job.apply_url,
    note: portal
      ? `${portal} needs you to sign in and press Apply yourself. Your referral email is already sent.`
      : "This company's application page needs you to press Apply (it may have a captcha or login).",
  };
}

// ---------- Google Forms ----------

type Question = {
  entry: string;
  title: string;
  help: string;
  type: number; // 0 short, 1 paragraph, 2 multiple choice, 3 dropdown, 4 checkboxes, 5 scale, 7 grid, 9 date, 10 time, 13 file
  options: string[];
  required: boolean;
};

type Parsed = { action: string; viewUrl: string; title: string; questions: Question[]; pages: number; fbzx: string | null; needsSignIn: boolean; hasUpload: boolean };

const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36";

async function loadForm(url: string): Promise<Parsed> {
  const res = await fetch(url, { headers: { "User-Agent": UA, "Accept-Language": "en" }, redirect: "follow", cache: "no-store" });
  const finalUrl = res.url || url;
  const html = await res.text();
  if (/accounts\.google\.com/.test(finalUrl) || /ServiceLogin/.test(finalUrl)) {
    return { action: "", viewUrl: url, title: "", questions: [], pages: 1, fbzx: null, needsSignIn: true, hasUpload: false };
  }
  const m = html.match(/FB_PUBLIC_LOAD_DATA_\s*=\s*([\s\S]*?);\s*<\/script>/);
  if (!m) throw new Error("No form data on page");
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const data = JSON.parse(m[1]) as any[];
  const formId = finalUrl.match(/\/forms\/d\/e\/([^/]+)/)?.[1];
  if (!formId) throw new Error("Unknown form URL");
  const items = (data?.[1]?.[1] ?? []) as unknown[][];
  const questions: Question[] = [];
  let pages = 1;
  let hasUpload = false;
  for (const it of items) {
    const type = it[3] as number;
    if (type === 8) pages++;
    if (type === 13) hasUpload = true;
    const answers = it[4] as unknown[][] | null;
    if (!answers?.length) continue;
    // Grids have one entry per row; we treat each row as its own question.
    for (const a of answers) {
      const rowLabel = type === 7 && Array.isArray(a[3]) ? ` (${(a[3] as string[])[0]})` : "";
      questions.push({
        entry: String(a[0]),
        title: String(it[1] ?? "") + rowLabel,
        help: String(it[2] ?? ""),
        type,
        options: ((a[1] as unknown[][] | null) ?? []).map((o) => String(o?.[0] ?? "")).filter(Boolean),
        required: a[2] === 1,
      });
    }
  }
  // Settings index 10 / 6: 1 means "verified" email collection, which needs a Google sign-in.
  const needsSignIn = data?.[1]?.[10]?.[6] === 1;
  const fbzx = html.match(/name="fbzx"\s+value="([^"]+)"/)?.[1] ?? null;
  return {
    action: `https://docs.google.com/forms/d/e/${formId}/formResponse`,
    viewUrl: `https://docs.google.com/forms/d/e/${formId}/viewform`,
    title: String(data?.[1]?.[8] ?? data?.[3] ?? ""),
    questions,
    pages,
    fbzx,
    needsSignIn,
    hasUpload,
  };
}

type Facts = Record<string, string>;

function facts(profile: Profile, resumeLink: string | null, job: { title: string; company: string }): Facts {
  const p = profile.parsed;
  const name = profile.full_name || p?.full_name || "";
  const [first, ...rest] = name.split(/\s+/);
  const exp = p?.experience?.[0];
  const edu = p?.education?.[0];
  const f: Facts = {
    full_name: name,
    first_name: first ?? "",
    last_name: rest.join(" "),
    email: profile.email || p?.email || "",
    phone: profile.phone || p?.phone || "",
    current_location: profile.current_location || p?.location || "",
    preferred_locations: profile.preferred_locations.join(", "),
    total_experience_years: String(profile.experience_years ?? p?.total_experience_years ?? ""),
    current_company: exp && /present|current|now/i.test(exp.end || "present") ? exp.company : "",
    current_title: exp && /present|current|now/i.test(exp.end || "present") ? exp.title : "",
    latest_company: exp?.company ?? "",
    latest_title: exp?.title ?? "",
    skills: (p?.skills ?? []).slice(0, 15).join(", "),
    degree: edu?.degree ?? "",
    college: edu?.institution ?? "",
    graduation_year: edu?.year ?? "",
    linkedin_url: profile.linkedin_url ?? "",
    portfolio_url: profile.portfolio_url ?? "",
    resume_link: profile.resume_url || resumeLink || "",
    open_to_remote: profile.remote_ok ? "Yes" : "No",
    role_applying_for: job.title,
    company: job.company,
  };
  return Object.fromEntries(Object.entries(f).filter(([, v]) => Boolean(v)));
}

/** Simple keyword matching, used without AI and as a safety net for basic fields. */
function basicAnswer(q: Question, f: Facts): string | null {
  const t = `${q.title} ${q.help}`.toLowerCase();
  const pick = (k: string) => f[k] ?? null;
  if (q.type === 0 || q.type === 1) {
    if (/e-?mail/.test(t)) return pick("email");
    if (/first name/.test(t)) return pick("first_name");
    if (/last name|surname/.test(t)) return pick("last_name");
    if (/\bname\b/.test(t) && !/company|college|university|referr|institute/.test(t)) return pick("full_name");
    if (/phone|mobile|contact (no|number)|whatsapp/.test(t)) return pick("phone");
    if (/linkedin/.test(t)) return pick("linkedin_url");
    if (/github|portfolio|website/.test(t)) return pick("portfolio_url");
    if (/resume|cv\b/.test(t) && /link|url|drive/.test(t)) return pick("resume_link");
    if (/(total|years of|yrs).*(experience|exp)|experience.*(years|yrs)/.test(t)) return pick("total_experience_years");
    if (/current (company|organi[sz]ation|employer)/.test(t)) return pick("current_company");
    if (/current (designation|role|title|position)/.test(t)) return pick("current_title");
    if (/preferred location/.test(t)) return pick("preferred_locations");
    if (/current (city|location)|where.*(based|located)|\blocation\b|\bcity\b/.test(t)) return pick("current_location");
    if (/college|university|institute/.test(t)) return pick("college");
    if (/degree|qualification/.test(t)) return pick("degree");
    if (/graduat|passing year|year of passing/.test(t)) return pick("graduation_year");
    if (/skills|tech stack/.test(t)) return pick("skills");
    if (/position|role/.test(t) && /apply/.test(t)) return pick("role_applying_for");
  }
  if ((q.type === 2 || q.type === 3) && /remote/.test(t)) {
    const want = f.open_to_remote?.toLowerCase();
    return q.options.find((o) => o.toLowerCase().startsWith(want ?? "")) ?? null;
  }
  return null;
}

const AnswersSchema = z.object({
  answers: z.array(z.object({ entry: z.string(), answer: z.string(), values: z.array(z.string()) })),
});

async function aiAnswers(questions: Question[], f: Facts, job: { title: string; company: string }, description: string | null) {
  const res = await generateJson({
    schema: AnswersSchema,
    system: [
      "You fill a job application form for a candidate, using only the candidate facts given.",
      "For each question return its entry id and:",
      "- answer: the text answer for short/paragraph questions, or the exact option text for multiple choice/dropdown/scale.",
      "- values: for checkbox questions, the exact option texts to tick (else an empty list).",
      "Rules:",
      "- Never invent facts. If the facts don't answer a factual question (salary, notice period, date of birth, gender, ",
      "  address, ID numbers, referral codes, availability dates, etc.), return an empty answer and empty values.",
      "- For choice questions, only use option texts exactly as listed.",
      "- For open questions like 'why do you want to join' or 'tell us about yourself', write 2-3 honest sentences ",
      "  from the facts and the job; that's allowed.",
      "- Consent/acknowledgement checkboxes (e.g. 'I confirm the information is correct'): tick them.",
    ].join("\n"),
    user: [
      `<candidate_facts>${JSON.stringify(f)}</candidate_facts>`,
      `<job>${JSON.stringify({ title: job.title, company: job.company, description: (description ?? "").slice(0, 3000) })}</job>`,
      `<questions>${JSON.stringify(questions.map((q) => ({ entry: q.entry, question: q.title, help: q.help.slice(0, 200), kind: KIND[q.type] ?? "other", options: q.options, required: q.required })))}</questions>`,
    ].join("\n"),
  });
  return new Map(res.answers.map((a) => [a.entry, a]));
}

const KIND: Record<number, string> = { 0: "short", 1: "paragraph", 2: "multiple_choice", 3: "dropdown", 4: "checkboxes", 5: "scale", 7: "grid_row" };

async function fillGoogleForm(url: string, job: Pick<Job, "title" | "company" | "description">, profile: Profile, resumeLink: string | null): Promise<FormResult> {
  const form = await loadForm(url);
  if (form.needsSignIn) {
    return { status: "needs_click", url, note: "This Google Form needs you to sign in with Google, so open it and submit it yourself." };
  }
  const f = facts(profile, resumeLink, job);
  const answerable = form.questions.filter((q) => [0, 1, 2, 3, 4, 5, 7].includes(q.type));

  let ai: Map<string, { answer: string; values: string[] }> | null = null;
  if (aiProvider() && answerable.length) {
    ai = await aiAnswers(answerable, f, job, job.description).catch((e) => {
      console.error("AI form answers failed", e);
      return null;
    });
  }

  const values = new Map<string, string[]>();
  const missing: string[] = [];
  for (const q of form.questions) {
    let vals: string[] = [];
    const basic = basicAnswer(q, f);
    const a = ai?.get(q.entry);
    if (q.type === 4) vals = (a?.values ?? []).filter((v) => q.options.includes(v));
    else if ([2, 3, 5, 7].includes(q.type)) {
      const v = a?.answer && q.options.includes(a.answer) ? a.answer : basic;
      if (v && q.options.includes(v)) vals = [v];
    } else if (q.type === 0 || q.type === 1) {
      const v = basic || a?.answer?.trim();
      if (v) vals = [v];
    }
    if (vals.length) values.set(q.entry, vals);
    else if (q.required) missing.push(q.title.trim() || (q.type === 13 ? "File upload" : "A required question"));
  }

  const prefill = new URL(form.viewUrl);
  prefill.searchParams.set("usp", "pp_url");
  for (const [entry, vs] of values) for (const v of vs) prefill.searchParams.append(`entry.${entry}`, v);
  const prefilled = prefill.toString();

  if (form.hasUpload || missing.length) {
    const what = form.hasUpload && !missing.length ? "a file upload" : missing.slice(0, 3).map((m) => `"${m}"`).join(", ") + (missing.length > 3 ? ` and ${missing.length - 3} more` : "");
    return {
      status: "needs_click",
      url: prefilled,
      note: `We filled in ${values.size} answer${values.size === 1 ? "" : "s"}. Only you can answer ${what}. Open the form, check it and press Submit.`,
    };
  }

  // Submit. All pages' answers go in one request; pageHistory tells Google which pages were seen.
  const body = new URLSearchParams();
  for (const [entry, vs] of values) for (const v of vs) body.append(`entry.${entry}`, v);
  if (f.email) body.set("emailAddress", f.email);
  body.set("fvv", "1");
  body.set("pageHistory", Array.from({ length: form.pages }, (_, i) => i).join(","));
  if (form.fbzx) {
    body.set("fbzx", form.fbzx);
    body.set("partialResponse", JSON.stringify([null, null, form.fbzx]));
  }
  const res = await fetch(form.action, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded", "User-Agent": UA, Referer: form.viewUrl },
    body,
    redirect: "follow",
    cache: "no-store",
  });
  const html = await res.text();
  // The confirmation page has no question inputs; a validation error re-renders the form.
  const ok = res.ok && !/name="entry\.\d+"/.test(html) && !/accounts\.google\.com/.test(res.url);
  if (ok) return { status: "submitted", url: form.viewUrl, note: `Google Form "${form.title || job.company}" submitted for you.` };
  return {
    status: "needs_click",
    url: prefilled,
    note: "We filled in the Google Form but Google didn't accept the automatic submit. Open it and press Submit.",
  };
}
