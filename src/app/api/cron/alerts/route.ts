import { NextResponse } from "next/server";
import { errorMessage } from "@/lib/errors";
import { cronAuthError } from "@/lib/cron-auth";
import { runDueAlerts } from "@/lib/alerts";

export const maxDuration = 300;

/**
 * Called on a schedule (Vercel Cron, cron-job.org, Windows Task Scheduler via `npm run alerts`).
 * Needs the header `Authorization: Bearer <CRON_SECRET>`.
 */
async function handle(req: Request) {
  const denied = cronAuthError(req, "job alerts");
  if (denied) return NextResponse.json({ error: denied.error }, { status: denied.status });
  try {
    const summary = await runDueAlerts(240_000);
    return NextResponse.json({
      due: summary.due,
      processed: summary.processed,
      emailed: summary.results.filter((r) => r.emailed > 0).length,
      failed: summary.results.filter((r) => r.error).length,
    });
  } catch (e) {
    console.error(e);
    return NextResponse.json({ error: errorMessage(e, "Alert run failed") }, { status: 500 });
  }
}

export const GET = handle;
export const POST = handle;
