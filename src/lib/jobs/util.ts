import { createHash } from "crypto";

export function hashId(...parts: (string | null | undefined)[]) {
  return createHash("sha1")
    .update(parts.map((p) => (p ?? "").toLowerCase().trim()).join("|"))
    .digest("hex")
    .slice(0, 24);
}

/** Converts "3 days ago" / "5 hours ago" into an ISO date. */
export function relativeToDate(text: string | null | undefined): string | null {
  if (!text) return null;
  const m = text.match(/(\d+)\+?\s*(minute|hour|day|week|month)/i);
  if (!m) return /just|today/i.test(text) ? new Date().toISOString() : null;
  const n = Number(m[1]);
  const unit = m[2].toLowerCase();
  const ms =
    unit === "minute" ? 6e4 : unit === "hour" ? 36e5 : unit === "day" ? 864e5 : unit === "week" ? 6048e5 : 2592e6;
  return new Date(Date.now() - n * ms).toISOString();
}

export function domainFromUrl(url: string | null | undefined): string | null {
  if (!url) return null;
  try {
    const host = new URL(url.startsWith("http") ? url : `https://${url}`).hostname.replace(/^www\./, "");
    return host || null;
  } catch {
    return null;
  }
}
