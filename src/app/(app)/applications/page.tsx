import { getUser } from "@/lib/supabase/server";
import { PageHeader } from "@/components/ui";
import { ApplicationsPipeline, type PipelineItem } from "@/components/applications-pipeline";
import type { Application } from "@/lib/types";

export const metadata = { title: "Applications" };

export default async function ApplicationsPage() {
  const { supabase } = await getUser();
  const { data } = await supabase.from("applications").select("*").order("created_at", { ascending: false }).limit(500);
  const apps = (data ?? []) as Application[];

  // When each job was posted, for the "this posting is old, apply directly" nudge.
  const jobIds = [...new Set(apps.map((a) => a.job_id).filter((id): id is string => Boolean(id)))];
  const { data: jobs } = jobIds.length
    ? await supabase.from("jobs").select("id, posted_at").in("id", jobIds)
    : { data: [] as { id: string; posted_at: string | null }[] };
  const postedAt = new Map((jobs ?? []).map((j) => [j.id as string, j.posted_at as string | null]));
  const items: PipelineItem[] = apps.map((a) => ({ ...a, posted_at: a.job_id ? postedAt.get(a.job_id) ?? null : null }));
  const sent = apps.filter((a) => a.status === "sent").length;

  return (
    <div>
      <PageHeader
        title="Applications"
        description={`${sent} email${sent === 1 ? "" : "s"} sent. Ask for the referral first, then apply on the job site if there's no reply in about 3 days.`}
      />
      <ApplicationsPipeline items={items} />
    </div>
  );
}
