// Runs one job-alert pass against your Referly server.
// Usage: npm run alerts   (reads NEXT_PUBLIC_APP_URL and CRON_SECRET from .env.local)
// On Windows, schedule it with Task Scheduler while `npm run dev` or `npm start` is running.
const base = (process.env.ALERTS_URL || process.env.NEXT_PUBLIC_APP_URL || "http://localhost:3000").replace(/\/$/, "");
const secret = process.env.CRON_SECRET;
if (!secret) {
  console.error("Set CRON_SECRET in .env.local first.");
  process.exit(1);
}
const res = await fetch(`${base}/api/cron/alerts`, { method: "POST", headers: { Authorization: `Bearer ${secret}` } });
const text = await res.text();
console.log(res.status, text);
process.exit(res.ok ? 0 : 1);
