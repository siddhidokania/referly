import { Suspense } from "react";
import { redirect } from "next/navigation";
import { getUser } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { getUsage } from "@/lib/billing";
import { JobBoard } from "@/components/job-board";
import type { Application, Job } from "@/lib/types";

export const metadata = { title: "Jobs" };

export default async function DashboardPage() {
  const { supabase, user } = await getUser();
  const { data: profile } = await supabase.from("profiles").select("onboarded, parsed").eq("id", user!.id).single();
  if (!profile?.onboarded || !profile.parsed) redirect("/onboarding");

  const [{ data: jobs }, { data: applications }, { data: gmail }, usage] = await Promise.all([
    supabase.from("jobs").select("*").eq("hidden", false).order("score", { ascending: false }).limit(150),
    supabase.from("applications").select("*").order("created_at", { ascending: false }).limit(500),
    createAdminClient().from("gmail_tokens").select("user_id").eq("user_id", user!.id).maybeSingle(),
    getUsage(supabase, user!.id),
  ]);

  return (
    <Suspense>
      <JobBoard
        jobs={(jobs ?? []) as Job[]}
        applications={(applications ?? []) as Application[]}
        gmailConnected={Boolean(gmail)}
        canSend={usage.canSend}
        limitReason={usage.reason}
      />
    </Suspense>
  );
}
