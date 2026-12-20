import { NextResponse } from "next/server";
import { errorMessage } from "@/lib/errors";
import { cronAuthError } from "@/lib/cron-auth";
import { runIngest } from "@/lib/ingest";

export const maxDuration = 300;

/**
 * The always-on job collector. Call it every few minutes:
 *  - locally: `npm run collector` (keeps running and calls this every INGEST_EVERY_MINUTES)
 *  - deployed: Supabase Cron (supabase/cron-ingest.sql) or cron-job.org
 * Needs the header `Authorization: Bearer <CRON_SECRET>`.
 */
async function handle(req: Request) {
  const denied = cronAuthError(req, "the job collector");
  if (denied) return NextResponse.json({ error: denied.error }, { status: denied.status });
  try {
    return NextResponse.json(await runIngest());
  } catch (e) {
    console.error(e);
    const msg = errorMessage(e, "Collector run failed");
    const hint = /job_pool|ingest_runs/.test(msg) ? " Run supabase/update-6-job-pool.sql in the Supabase SQL editor first." : "";
    return NextResponse.json({ error: msg + hint }, { status: 500 });
  }
}

export const GET = handle;
export const POST = handle;
