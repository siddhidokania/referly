import "server-only";
import type { Job, Profile } from "./types";

/** A referral request built from a template, used when Claude isn't configured. */
export function templateReferralEmail(input: {
  profile: Profile;
  job: Pick<Job, "title" | "company" | "description" | "apply_url" | "location">;
  contact: { first_name: string | null; position: string | null };
  resumeAttached?: boolean;
}): { subject: string; body: string } {
  const { profile, job, contact, resumeAttached } = input;
  const p = profile.parsed;
  const name = profile.full_name || p?.full_name || "";
  const phone = profile.phone || p?.phone || "";
  const years = profile.experience_years ?? p?.total_experience_years ?? 0;
  const role = profile.target_roles[0] || p?.headline || p?.suggested_roles?.[0] || "";

  // Skills that the job description mentions come first; otherwise the top skills from the resume.
  const skills = p?.skills ?? [];
  const desc = `${job.title} ${job.description ?? ""}`.toLowerCase();
  const matching = skills.filter((s) => s.length > 1 && desc.includes(s.toLowerCase()));
  const shown = (matching.length >= 2 ? matching : [...matching, ...skills.filter((s) => !matching.includes(s))]).slice(0, 4);
  const skillText =
    shown.length > 1 ? `${shown.slice(0, -1).join(", ")} and ${shown[shown.length - 1]}` : shown[0] ?? "";

  const recent = p?.experience?.[0];

  const intro: string[] = [];
  if (years >= 1) {
    const y = Number.isInteger(years) ? years : years.toFixed(1);
    intro.push(`I'm ${role ? `a ${role} ` : ""}with ${y} year${years === 1 ? "" : "s"} of experience`);
  } else if (role) {
    intro.push(`I'm an aspiring ${role}`);
  } else {
    intro.push("I'm early in my career");
  }
  if (recent?.company) intro[0] += `, most recently as ${recent.title || "part of the team"} at ${recent.company}`;
  let fit = `${intro[0]}.`;
  if (skillText) fit += ` My work has been mostly with ${skillText}, which lines up well with what this role needs.`;

  const greeting = contact.first_name ? `Hi ${contact.first_name},` : "Hi there,";
  const body = [
    greeting,
    "",
    `I came across the ${job.title} opening at ${job.company}${job.location ? ` (${job.location})` : ""} and I'm very interested in it. ${fit}`,
    "",
    `Would you be open to referring me for this role, or pointing me to the right person on the team? ${resumeAttached ? "I've attached my resume, and I'm happy to share" : "I can share my resume and"} any other details you need.`,
    job.apply_url ? `\nHere's the job link: ${job.apply_url}` : "",
    "",
    "Thank you for your time.",
    "",
    "Best regards,",
    name,
    phone,
    "",
    "If this isn't relevant, just let me know and I won't follow up.",
  ]
    .filter((l, i, a) => !(l === "" && a[i - 1] === ""))
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();

  const subject = `Referral request: ${job.title} at ${job.company}`.slice(0, 120);
  return { subject, body };
}

/** A job application to the person who posted the job, used when no AI key is set. */
export function templateApplicationEmail(input: {
  profile: Profile;
  job: Pick<Job, "title" | "company" | "description" | "apply_url" | "location">;
  contact: { first_name: string | null; position: string | null };
  resumeAttached?: boolean;
}): { subject: string; body: string } {
  const { profile, job, contact, resumeAttached } = input;
  const p = profile.parsed;
  const name = profile.full_name || p?.full_name || "";
  const phone = profile.phone || p?.phone || "";
  const years = profile.experience_years ?? p?.total_experience_years ?? 0;

  const skills = p?.skills ?? [];
  const desc = `${job.title} ${job.description ?? ""}`.toLowerCase();
  const matching = skills.filter((s) => s.length > 1 && desc.includes(s.toLowerCase()));
  const shown = (matching.length >= 2 ? matching : [...matching, ...skills.filter((s) => !matching.includes(s))]).slice(0, 4);
  const skillText =
    shown.length > 1 ? `${shown.slice(0, -1).join(", ")} and ${shown[shown.length - 1]}` : shown[0] ?? "";
  const recent = p?.experience?.[0];

  let about: string;
  if (years >= 1) {
    const y = Number.isInteger(years) ? years : years.toFixed(1);
    about = `I have ${y} year${years === 1 ? "" : "s"} of experience`;
    if (recent?.company) about += `, most recently as ${recent.title || "part of the team"} at ${recent.company}`;
  } else if (p?.education?.[0]?.institution) {
    const e = p.education[0];
    about = `I'm ${e.degree ? `a ${e.degree} ` : "a "}${e.year && Number(e.year) > new Date().getFullYear() ? "student" : "graduate"} from ${e.institution}`;
  } else {
    about = "I'm early in my career and keen to grow in this kind of role";
  }
  about += ".";
  if (skillText) about += ` I've worked mostly with ${skillText}, which matches what you're looking for.`;

  const body = [
    contact.first_name ? `Hi ${contact.first_name},` : "Hi,",
    "",
    `${contact.position?.toLowerCase().includes("inbox") ? "I came across" : "I saw your post about"} the ${job.title} opening at ${job.company}${job.location ? ` (${job.location})` : ""} and I'd like to apply. ${about}`,
    "",
    resumeAttached ? "I've attached my resume for your review." : "I'd be glad to share my resume.",
    "I'd love to talk about how I can help the team. Thank you for your time.",
    "",
    "Best regards,",
    name,
    phone,
    profile.linkedin_url ?? "",
  ]
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();

  const subject = `Application for ${job.title}${name ? ` - ${name}` : ""}`.slice(0, 120);
  return { subject, body };
}
