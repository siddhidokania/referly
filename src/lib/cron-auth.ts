import "server-only";
import { timingSafeEqual } from "crypto";

/** Checks `Authorization: Bearer <CRON_SECRET>`. Returns an error message, or null when allowed. */
export function cronAuthError(req: Request, feature: string): { error: string; status: number } | null {
  const secret = process.env.CRON_SECRET?.trim();
  if (!secret) return { error: `Set CRON_SECRET to turn on ${feature}.`, status: 500 };
  const given = Buffer.from(req.headers.get("authorization") ?? "");
  const expected = Buffer.from(`Bearer ${secret}`);
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) return { error: "Unauthorized", status: 401 };
  return null;
}
