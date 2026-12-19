import { NextResponse } from "next/server";
import { errorMessage } from "@/lib/errors";
import { getUser } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { discoverJobs, sourcesConfigured } from "@/lib/jobs";
import type { Profile } from "@/lib/types";

export const maxDuration = 60;

export async function POST() {
  const { supabase, user } = await getUser();
  if (!user) return NextResponse.json({ error: "Not signed in" }, { status: 401 });

  const src = sourcesConfigured();
  if (!src.serpapi && !src.jsearch) {
    return NextResponse.json({ error: "No job sources configured. Add SERPAPI_KEY or RAPIDAPI_KEY." }, { status: 500 });
  }

  const { data: profile } = await supabase.from("profiles").select("*").eq("id", user.id).single<Profile>();
  if (!profile?.parsed) return NextResponse.json({ error: "Upload your resume first." }, { status: 400 });

  try {
    const jobs = await discoverJobs(profile);
    if (jobs.length) {
      const admin = createAdminClient();
      const { error } = await admin
        .from("jobs")
        .upsert(
          jobs.slice(0, 200).map((j) => ({ ...j, user_id: user.id })),
          { onConflict: "user_id,external_id", ignoreDuplicates: false },
        );
      if (error) throw error;
    }
    if (!jobs.length) {
      return NextResponse.json(
        {
          error: jobs.warnings.length
            ? `No jobs found because the job search failed: ${jobs.warnings.join(" · ")}`
            : "No jobs found for your roles this week. Try broader role names (e.g. Software Engineer) or add a preferred location like Bengaluru or Remote.",
          found: 0,
        },
        { status: jobs.warnings.length ? 502 : 200 },
      );
    }
    return NextResponse.json({ found: jobs.length, warnings: jobs.warnings });
  } catch (e) {
    console.error(e);
    return NextResponse.json({ error: errorMessage(e, "Search failed") }, { status: 500 });
  }
}
