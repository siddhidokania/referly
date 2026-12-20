import { NextResponse } from "next/server";
import { getProfile } from "@/lib/profile";
import { errorMessage } from "@/lib/errors";
import { getUser } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { discoverJobs, sourcesConfigured } from "@/lib/jobs";
import { experienceFits } from "@/lib/experience";
import { profileLevel } from "@/lib/profile-values";
import { matchRecentPoolToUser } from "@/lib/ingest";

export const maxDuration = 60;

export async function POST() {
  const { user } = await getUser();
  if (!user) return NextResponse.json({ error: "Not signed in" }, { status: 401 });

  const src = sourcesConfigured();
  if (!src.serpapi && !src.jsearch) {
    return NextResponse.json({ error: "No job sources configured. Add SERPAPI_KEY or RAPIDAPI_KEY." }, { status: 500 });
  }

  const { data: profile } = await getProfile(user.id).then((data) => ({ data }));
  if (!profile?.parsed) return NextResponse.json({ error: "Upload your resume first." }, { status: 400 });

  try {
    // Jobs found before the user set (or changed) their experience level: hide the ones they can't get.
    const admin = createAdminClient();
    const level = profileLevel(profile);
    const { data: existing } = await admin.from("jobs").select("id, title, description").eq("user_id", user.id).eq("hidden", false).limit(1000);
    const misfits = (existing ?? []).filter((j) => !experienceFits(j, level)).map((j) => j.id as string);
    if (misfits.length) await admin.from("jobs").update({ hidden: true }).eq("user_id", user.id).in("id", misfits);

    // Jobs the always-on collector already found for everyone in the last few days.
    const fromPool = await matchRecentPoolToUser(profile).catch((e) => (console.error("Pool match failed", e), 0));
    const jobs = await discoverJobs(profile);
    if (jobs.length) {
      const { error } = await admin
        .from("jobs")
        .upsert(
          jobs.slice(0, 200).map((j) => ({ ...j, user_id: user.id })),
          { onConflict: "user_id,external_id", ignoreDuplicates: false },
        );
      if (error) throw error;
    }
    if (!jobs.length && fromPool) return NextResponse.json({ found: fromPool, warnings: jobs.warnings });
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
    return NextResponse.json({ found: jobs.length + fromPool, warnings: jobs.warnings });
  } catch (e) {
    console.error(e);
    return NextResponse.json({ error: errorMessage(e, "Search failed") }, { status: 500 });
  }
}
