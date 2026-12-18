import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";

export const FREE_APPLICATIONS = Number(process.env.FREE_APPLICATIONS ?? 10);
export const DAILY_SEND_LIMIT = Number(process.env.DAILY_SEND_LIMIT ?? 25);
export const PLAN_PRICE_INR = 199;

export type Usage = {
  sent: number;
  sentToday: number;
  freeLeft: number;
  subscribed: boolean;
  currentEnd: string | null;
  canSend: boolean;
  reason: string | null;
};

export async function getUsage(supabase: SupabaseClient, userId: string): Promise<Usage> {
  const since = new Date();
  since.setHours(0, 0, 0, 0);
  const [{ count: sent }, { count: sentToday }, { data: sub }] = await Promise.all([
    supabase.from("applications").select("id", { count: "exact", head: true }).eq("user_id", userId).eq("status", "sent"),
    supabase
      .from("applications")
      .select("id", { count: "exact", head: true })
      .eq("user_id", userId)
      .eq("status", "sent")
      .gte("sent_at", since.toISOString()),
    supabase.from("subscriptions").select("status, current_end").eq("user_id", userId).maybeSingle(),
  ]);

  const subscribed =
    sub?.status === "active" && (!sub.current_end || new Date(sub.current_end).getTime() > Date.now());
  const freeLeft = Math.max(0, FREE_APPLICATIONS - (sent ?? 0));
  let reason: string | null = null;
  if (!subscribed && freeLeft === 0) reason = "You've used your free applications. Upgrade to keep applying.";
  else if ((sentToday ?? 0) >= DAILY_SEND_LIMIT)
    reason = `Daily limit of ${DAILY_SEND_LIMIT} referral emails reached. This keeps your Gmail account safe. Try again tomorrow.`;

  return {
    sent: sent ?? 0,
    sentToday: sentToday ?? 0,
    freeLeft,
    subscribed,
    currentEnd: sub?.current_end ?? null,
    canSend: reason === null,
    reason,
  };
}
