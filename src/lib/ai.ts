import "server-only";
import { z } from "zod";
import type { ParsedResume, Profile, Job } from "./types";
import { parseResumeBasic } from "./resume-basic";
import { templateApplicationEmail, templateReferralEmail } from "./email-template";
import { aiProvider, generateJson } from "./llm";

/**
 * AI is optional. Gemini (free) or Claude is used when its key is set;
 * otherwise the app uses simple parsing and templates instead.
 */
export function aiEnabled() {
  return aiProvider() !== null;
}

const ResumeSchema = z.object({
  full_name: z.string(),
  email: z.string(),
  phone: z.string(),
  headline: z.string(),
  summary: z.string(),
  location: z.string(),
  total_experience_years: z.number(),
  skills: z.array(z.string()),
  suggested_roles: z.array(z.string()),
  experience: z.array(
    z.object({
      company: z.string(),
      title: z.string(),
      start: z.string(),
      end: z.string(),
      highlights: z.array(z.string()),
    }),
  ),
  education: z.array(z.object({ institution: z.string(), degree: z.string(), year: z.string() })),
});

/** Turns raw resume text into a structured profile. */
export async function parseResume(resumeText: string): Promise<ParsedResume> {
  if (!aiEnabled()) return parseResumeBasic(resumeText);
  try {
    return await parseResumeWithAI(resumeText);
  } catch (e) {
    // Bad key, no credits, rate limit, network: fall back instead of failing the upload.
    console.error("AI resume parsing failed, using basic parser", e);
    return parseResumeBasic(resumeText);
  }
}

async function parseResumeWithAI(resumeText: string): Promise<ParsedResume> {
  return generateJson({
    schema: ResumeSchema,
    system:
      "You extract structured data from resumes. Use an empty string or empty list when a field is missing. " +
      "skills: concrete, deduplicated skills and tools (max 30). suggested_roles: 3-5 job titles this person " +
      "should apply for next, based on their experience level. total_experience_years: full-time work only, a number.",
    user: `<resume>\n${resumeText.slice(0, 60000)}\n</resume>`,
  });
}

const EmailSchema = z.object({ subject: z.string(), body: z.string() });

type EmailInput = {
  profile: Profile;
  job: Pick<Job, "title" | "company" | "description" | "apply_url" | "location">;
  contact: { first_name: string | null; position: string | null };
  resumeAttached?: boolean;
};

/** Writes a short, personal referral request (AI if configured, otherwise a template). */
export async function writeReferralEmail(input: EmailInput): Promise<{ subject: string; body: string }> {
  if (!aiEnabled()) return templateReferralEmail(input);
  try {
    return await writeReferralEmailWithAI(input);
  } catch (e) {
    console.error("AI email writing failed, using template", e);
    return templateReferralEmail(input);
  }
}

async function writeReferralEmailWithAI(input: EmailInput): Promise<{ subject: string; body: string }> {
  const { profile, job, contact, resumeAttached } = input;
  const p = profile.parsed;
  const candidate = {
    name: profile.full_name || p?.full_name,
    phone: profile.phone || p?.phone || undefined,
    headline: p?.headline,
    experience_years: profile.experience_years ?? p?.total_experience_years,
    skills: p?.skills?.slice(0, 15),
    recent_experience: p?.experience?.slice(0, 3),
    education: p?.education?.slice(0, 2),
  };

  return generateJson({
    schema: EmailSchema,
    system: [
      "You write referral request emails that a job seeker sends to an employee at a company.",
      "Rules:",
      "- 90 to 140 words in the body. Plain text, no markdown, no emojis.",
      "- Greet the contact by first name if known, otherwise 'Hi there'.",
      "- Name the exact role and why the candidate fits, using 2 specific, true facts from their profile that match the job description's requirements.",
      "- Ask politely if they would be open to referring the candidate or pointing them to the right person.",
      resumeAttached
        ? "- Say the resume is attached."
        : "- Write 'I can share my resume' (nothing is attached).",
      "- Include the job link if provided.",
      "- Never invent facts about the candidate or the contact.",
      "- Sign off with the candidate's name, and their phone number on the next line if provided.",
      "- End with one short line: 'If this isn't relevant, just let me know and I won't follow up.'",
      "- Subject: under 70 characters, mentions the role.",
    ].join("\n"),
    user: [
          `<candidate>${JSON.stringify(candidate)}</candidate>`,
          `<job>${JSON.stringify({
            title: job.title,
            company: job.company,
            location: job.location,
            link: job.apply_url,
            description: (job.description ?? "").slice(0, 6000),
          })}</job>`,
          `<contact>${JSON.stringify(contact)}</contact>`,
        ].join("\n"),
  });
}

/**
 * Writes a job application to the person who posted the job and asked for resumes
 * by email (AI if configured, otherwise a template).
 */
export async function writeApplicationEmail(input: EmailInput): Promise<{ subject: string; body: string }> {
  if (!aiEnabled()) return templateApplicationEmail(input);
  try {
    return await writeApplicationEmailWithAI(input);
  } catch (e) {
    console.error("AI email writing failed, using template", e);
    return templateApplicationEmail(input);
  }
}

async function writeApplicationEmailWithAI(input: EmailInput): Promise<{ subject: string; body: string }> {
  const { profile, job, contact, resumeAttached } = input;
  const p = profile.parsed;
  const candidate = {
    name: profile.full_name || p?.full_name,
    phone: profile.phone || p?.phone || undefined,
    linkedin: profile.linkedin_url || undefined,
    headline: p?.headline,
    experience_years: profile.experience_years ?? p?.total_experience_years,
    skills: p?.skills?.slice(0, 15),
    recent_experience: p?.experience?.slice(0, 3),
    education: p?.education?.slice(0, 2),
  };
  return generateJson({
    schema: EmailSchema,
    system: [
      "You write a job application email that a job seeker sends to the person who posted a job opening and asked for resumes by email.",
      "Rules:",
      "- 80 to 130 words in the body. Plain text, no markdown, no emojis.",
      "- Greet the poster by first name if known, otherwise 'Hi'.",
      contact.position?.toLowerCase().includes("inbox")
        ? "- This goes to the company's careers inbox, not the person who posted: say which exact role it is and that the candidate is applying."
        : "- Say which post and exact role this is about, and that the candidate is applying.",
      "- Give 2 specific, true facts from the candidate's profile that match what the post asks for.",
      resumeAttached ? "- Say the resume is attached." : "- Offer to share the resume (nothing is attached).",
      "- Mention notice period or availability only if it is in the profile.",
      "- Never invent facts about the candidate.",
      "- Sign off with the candidate's name, then phone and LinkedIn on separate lines if provided.",
      "- Subject: under 70 characters, in the form 'Application for <role> - <candidate name>'.",
    ].join("\n"),
    user: [
      `<candidate>${JSON.stringify(candidate)}</candidate>`,
      `<job_post>${JSON.stringify({
        title: job.title,
        company: job.company,
        location: job.location,
        link: job.apply_url,
        text: (job.description ?? "").slice(0, 6000),
      })}</job_post>`,
      `<poster>${JSON.stringify(contact)}</poster>`,
    ].join("\n"),
  });
}

const PostsSchema = z.object({
  posts: z.array(
    z.object({
      index: z.number(),
      is_job_opening: z.boolean(),
      company: z.string(),
      role: z.string(),
      location: z.string(),
      remote: z.boolean(),
    }),
  ),
});

/** Reads LinkedIn post search snippets and pulls out real job openings. */
export async function extractHiringPosts(
  hits: { title: string; snippet: string; link: string }[],
): Promise<z.infer<typeof PostsSchema>["posts"]> {
  if (hits.length === 0) return [];
  if (!aiEnabled()) return extractHiringPostsBasic(hits);
  try {
    return await extractHiringPostsWithAI(hits);
  } catch (e) {
    console.error("AI post extraction failed, using basic parser", e);
    return extractHiringPostsBasic(hits);
  }
}

async function extractHiringPostsWithAI(
  hits: { title: string; snippet: string; link: string }[],
): Promise<z.infer<typeof PostsSchema>["posts"]> {
  const result = await generateJson({
    schema: PostsSchema,
    system:
      "Each item is a Google search result for a public LinkedIn post. For each one, decide if it announces a " +
      "specific job opening (not a job seeker's post, not general news). If it does, extract the hiring company, " +
      "the role, and the location. Use an empty string when unknown. Return one entry per input index.",
    user: JSON.stringify(hits.map((h, index) => ({ index, title: h.title, snippet: h.snippet }))),
  });
  return result.posts;
}

/**
 * Without Claude: read the post's search title/snippet with simple patterns like
 * "Acme is hiring a Frontend Engineer" or "hiring ... Engineer at Acme". Posts
 * where no company can be found are skipped.
 */
function extractHiringPostsBasic(hits: { title: string; snippet: string; link: string }[]) {
  const ROLE = String.raw`((?:senior |junior |sr\.? |jr\.? |lead |staff |principal )?[A-Z][\w+#./-]*(?: [A-Z][\w+#./-]*){0,4} (?:Engineer|Developer|Designer|Analyst|Scientist|Manager|Intern|Architect|Lead|Specialist|Executive|Consultant))`;
  const COMPANY = String.raw`([A-Z][\w&.-]*(?: [A-Z][\w&.-]*){0,3})`;
  const patterns = [
    new RegExp(`${COMPANY} (?:is|are) hiring(?: an?| for)?(?: a)? ${ROLE}`),
    new RegExp(`[Hh]iring(?: an?| for)?(?: a)? ${ROLE}(?: \\([^)]*\\))? (?:at|for|@) ${COMPANY}`),
    new RegExp(`${ROLE} (?:at|@) ${COMPANY}`),
  ];
  const bad = /^(we|i|my|our|the|linkedin|hiring|join|looking)$/i;
  return hits.flatMap((h, index) => {
    const text = `${h.title.replace(/ on LinkedIn:?/i, ":")} ${h.snippet}`.replace(/\s+/g, " ");
    if (!/hiring|looking for|opening|vacanc/i.test(text)) return [];
    for (const [i, re] of patterns.entries()) {
      const m = text.match(re);
      if (!m) continue;
      const [company, role] = i === 0 ? [m[1], m[2]] : [m[2], m[1]];
      if (!company || bad.test(company.split(" ")[0])) continue;
      return [{ index, is_job_opening: true, company: company.trim(), role: role.trim(), location: "", remote: /remote/i.test(text) }];
    }
    return [];
  });
}
