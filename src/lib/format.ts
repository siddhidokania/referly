export function timeAgo(iso: string | null | undefined) {
  if (!iso) return null;
  const s = (Date.now() - new Date(iso).getTime()) / 1000;
  if (s < 3600) return `${Math.max(1, Math.round(s / 60))}m ago`;
  if (s < 86400) return `${Math.round(s / 3600)}h ago`;
  const d = Math.round(s / 86400);
  return d < 30 ? `${d}d ago` : new Date(iso).toLocaleDateString("en-IN", { day: "numeric", month: "short" });
}

export const SOURCE_LABEL: Record<string, string> = {
  google_jobs: "Google Jobs",
  jsearch: "Job boards",
  linkedin_post: "LinkedIn post",
  x_post: "X post",
  company_site: "Company careers page",
};
