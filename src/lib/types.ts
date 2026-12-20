export type ParsedResume = {
  full_name: string;
  email: string;
  phone: string;
  headline: string;
  summary: string;
  location: string;
  total_experience_years: number;
  skills: string[];
  suggested_roles: string[];
  experience: { company: string; title: string; start: string; end: string; highlights: string[] }[];
  education: { institution: string; degree: string; year: string }[];
  /** Chosen by the user in the form (student, fresher, 0-1, 1-3, ...). Stored here so no schema change is needed. */
  experience_level?: import("./experience").ExperienceLevel;
};

export type Profile = {
  id: string;
  full_name: string | null;
  email: string | null;
  phone: string | null;
  resume_path: string | null;
  resume_text: string | null;
  parsed: ParsedResume | null;
  target_roles: string[];
  preferred_locations: string[];
  current_location: string | null;
  team_size: string | null;
  remote_ok: boolean;
  experience_years: number | null;
  onboarded: boolean;
  linkedin_url: string | null;
  portfolio_url: string | null;
  resume_url: string | null;
  alerts_enabled?: boolean | null;
  alerts_last_run_at?: string | null;
};

export type JobSource = "google_jobs" | "jsearch" | "linkedin_post" | "x_post" | "company_site";

export type RawJob = {
  external_id: string;
  source: JobSource;
  title: string;
  company: string;
  company_domain: string | null;
  location: string | null;
  remote: boolean;
  description: string | null;
  apply_url: string | null;
  posted_at: string | null;
  salary: string | null;
  /** "Send your resume to ..." address written in the post or description. Apply emails it directly. */
  apply_email?: string | null;
  /** Who posted the job (LinkedIn/X posts). */
  poster_name?: string | null;
};

export type Job = RawJob & {
  id: string;
  score: number;
  score_reasons: string[];
  created_at: string;
};

export type Application = {
  id: string;
  job_id: string | null;
  job_title: string;
  company: string;
  apply_url: string | null;
  contact_name: string | null;
  contact_email: string | null;
  contact_position: string | null;
  subject: string | null;
  body: string | null;
  status: "working" | "draft" | "sent" | "failed";
  error: string | null;
  sent_at: string | null;
  created_at: string;
  contact_linkedin: string | null;
  contact_source: "hunter" | "web_search" | "manual" | "job_post" | null;
  email_guessed: boolean | null;
  form_status: FormStatus | null;
  form_url: string | null;
  form_note: string | null;
  action_done: boolean | null;
};

/**
 * submitted: we filled and submitted a Google Form.
 * needs_click: the form is filled in (or ready to fill) but the user must open it and press Submit/Apply.
 * none: no application form found (the referral email is the application).
 */
export type FormStatus = "submitted" | "needs_click" | "none" | "failed";
