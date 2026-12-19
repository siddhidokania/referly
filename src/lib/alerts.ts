import "server-only";
import { createAdminClient } from "./supabase/admin";
import { discoverJobs } from "./jobs";
import { sendGmail } from "./gmail";
import { APP_NAME } from "./config";
import type { Profile, RawJob } from "./types";

/**
 * Job alerts: on a schedule, look for new jobs for each user and email them the
 * best new matches. The email goes from the user's own connected Gmail to itself,
 * so no separate email service is needed.
 */

export const ALERT_MIN_SCORE = Number(process.env.ALERT_MIN_SCORE ?? 55);
/** A user is never searched again sooner than this, however often the scheduler calls. */
export const ALERT_MIN_HOURS = Number(process.env.ALERT_MIN_HOURS ?? 6);
const MAX_IN_EMAIL = 5;

type AlertProfile = Profile;

export type AlertResult = { userId: string; found: number; fresh: number; emailed: number; error?: string };

export async function runAlertForUser(profile: AlertProfile, gmailEmail: string | null): Promise<AlertResult> {
  const admin = createAdminClient();
  const result: AlertResult = { userId: profile.id, found: 0, fresh: 0, emailed: 0 };

  // Rotate through the user's roles, one per run, to keep the number of searches low.
  const runs = Math.floor(Date.now() / (ALERT_MIN_HOURS * 36e5));
  const jobs = await discoverJobs(profile, { light: true, roleIndex: runs });
  result.found = jobs.length;

  let fresh: (RawJob & { score: number })[] = [];
  if (jobs.length) {
    const ids = jobs.map((j) => j.external_id);
    const { data: known } = await admin.from("jobs").select("external_id").eq("user_id", profile.id).in("external_id", ids);
    const seen = new Set((known ?? []).map((r) => r.external_id as string));
    fresh = jobs.filter((j) => !seen.has(j.external_id));

    // Only add new jobs; jobs already on the board keep their state.
    if (fresh.length) {
      const { error } = await admin
        .from("jobs")
        .upsert(fresh.slice(0, 100).map((j) => ({ ...j, user_id: profile.id })), { onConflict: "user_id,external_id", ignoreDuplicates: true });
      if (error) throw error;
    }
  }
  result.fresh = fresh.length;

  const best = fresh.filter((j) => j.score >= ALERT_MIN_SCORE).sort((a, b) => b.score - a.score).slice(0, MAX_IN_EMAIL);
  const to = gmailEmail || profile.email;
  if (best.length && gmailEmail && to) {
    const { subject, body } = alertEmail(profile, best);
    await sendGmail({ userId: profile.id, fromName: APP_NAME, to, subject, body });
    result.emailed = best.length;
  }

  await admin.from("profiles").update({ alerts_last_run_at: new Date().toISOString() }).eq("id", profile.id);
  return result;
}

export function alertEmail(profile: Pick<Profile, "full_name">, jobs: (RawJob & { score: number })[]) {
  const app = process.env.NEXT_PUBLIC_APP_URL || "";
  const first = (profile.full_name ?? "").split(/\s+/)[0];
  const lines = jobs.map((j, i) => {
    const meta = [j.company, j.location, `${Math.round(j.score)}% match`].filter(Boolean).join(" · ");
    const extra = j.apply_email ? "\n   You can apply by email to the person who posted this." : "";
    return `${i + 1}. ${j.title}\n   ${meta}${extra}${j.apply_url ? `\n   ${j.apply_url}` : ""}`;
  });
  const subject =
    jobs.length === 1
      ? `New match: ${jobs[0].title} at ${jobs[0].company}`
      : `${jobs.length} new jobs for you, including ${jobs[0].title} at ${jobs[0].company}`;
  const body = [
    first ? `Hi ${first},` : "Hi,",
    "",
    `${jobs.length === 1 ? "A new job matches" : `${jobs.length} new jobs match`} your profile:`,
    "",
    lines.join("\n\n"),
    "",
    app ? `Swipe right to apply: ${app}/dashboard` : "Open Referly to apply.",
    "",
    app ? `Turn these emails off in Settings: ${app}/settings#alerts` : "You can turn these emails off in Settings.",
  ].join("\n");
  return { subject: subject.slice(0, 140), body };
}

/** Runs alerts for every user who is due, oldest first, until the time budget runs out. */
export async function runDueAlerts(budgetMs: number) {
  const started = Date.now();
  const admin = createAdminClient();
  const dueBefore = new Date(Date.now() - ALERT_MIN_HOURS * 36e5).toISOString();
  const { data: profiles, error } = await admin
    .from("profiles")
    .select("*")
    .eq("onboarded", true)
    .not("parsed", "is", null)
    .neq("alerts_enabled", false)
    .or(`alerts_last_run_at.is.null,alerts_last_run_at.lt.${dueBefore}`)
    .order("alerts_last_run_at", { ascending: true, nullsFirst: true })
    .limit(200);
  if (error) throw error;

  const { data: tokens } = await admin.from("gmail_tokens").select("user_id, email");
  const gmailByUser = new Map((tokens ?? []).map((t) => [t.user_id as string, (t.email as string | null) ?? ""]));

  const results: AlertResult[] = [];
  for (const p of (profiles ?? []) as AlertProfile[]) {
    if (Date.now() - started > budgetMs) break;
    const gmail = gmailByUser.has(p.id) ? gmailByUser.get(p.id) || p.email : null;
    try {
      results.push(await runAlertForUser(p, gmail));
    } catch (e) {
      console.error("Alert run failed for", p.id, e);
      // Still mark the run, so one broken profile can't use up every scheduled call.
      await admin.from("profiles").update({ alerts_last_run_at: new Date().toISOString() }).eq("id", p.id);
      results.push({ userId: p.id, found: 0, fresh: 0, emailed: 0, error: e instanceof Error ? e.message : "failed" });
    }
  }
  return { due: profiles?.length ?? 0, processed: results.length, results };
}
