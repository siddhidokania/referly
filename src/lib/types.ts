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
};

export type JobSource = "google_jobs" | "jsearch" | "linkedin_post";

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
  status: "draft" | "sent" | "failed";
  error: string | null;
  sent_at: string | null;
  created_at: string;
};
