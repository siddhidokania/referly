// Keeps Referly finding new jobs nonstop, like Hopin: calls the collector every few minutes.
// Usage: npm run collector   (leave it running next to `npm run dev` or `npm start`)
// Reads NEXT_PUBLIC_APP_URL, CRON_SECRET and INGEST_EVERY_MINUTES (default 5) from .env.local.
const base = (process.env.COLLECTOR_URL || process.env.NEXT_PUBLIC_APP_URL || "http://localhost:3000").replace(/\/$/, "");
const secret = process.env.CRON_SECRET;
const every = Math.max(1, Number(process.env.INGEST_EVERY_MINUTES || 5));
if (!secret) {
  console.error("Set CRON_SECRET in .env.local first (any long random text).");
  process.exit(1);
}

async function runOnce() {
  const t = new Date().toLocaleTimeString();
  try {
    const res = await fetch(`${base}/api/cron/ingest`, {
      method: "POST",
      headers: { Authorization: `Bearer ${secret}` },
      signal: AbortSignal.timeout(290_000),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) return console.error(`[${t}] collector failed (${res.status}):`, data.error ?? data);
    const sources = (data.sources ?? [])
      .filter((s) => s.ran)
      .map((s) => `${s.source} ${s.found}${s.error ? " (error)" : ""}`)
      .join(", ");
    console.log(`[${t}] ${data.newJobs} new jobs, ${data.addedToFeeds} added to feeds · ${sources}`);
    for (const s of data.sources ?? []) if (s.error) console.error(`   ${s.source}: ${s.error}`);
  } catch (e) {
    console.error(`[${t}] couldn't reach ${base}. Is the app running?`, e instanceof Error ? e.message : e);
  }
}

console.log(`Collector running: checking for new jobs every ${every} min. Press Ctrl+C to stop.`);
await runOnce();
setInterval(runOnce, every * 60_000);
