import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { hmac, safeEqual } from "@/lib/razorpay";

type SubEntity = { id: string; status: string; current_end?: number | null; notes?: { user_id?: string } };

/** Razorpay webhook: subscription.activated / charged / halted / cancelled / completed. */
export async function POST(req: Request) {
  const raw = await req.text();
  const signature = req.headers.get("x-razorpay-signature") ?? "";
  if (!safeEqual(hmac(process.env.RAZORPAY_WEBHOOK_SECRET!, raw), signature)) {
    return NextResponse.json({ error: "Invalid signature" }, { status: 400 });
  }

  const event = JSON.parse(raw) as { event: string; payload: { subscription?: { entity: SubEntity } } };
  const sub = event.payload.subscription?.entity;
  if (!event.event.startsWith("subscription.") || !sub) return NextResponse.json({ ok: true });

  const admin = createAdminClient();
  const update = {
    status: sub.status,
    current_end: sub.current_end ? new Date(sub.current_end * 1000).toISOString() : null,
    updated_at: new Date().toISOString(),
  };
  const { data } = await admin
    .from("subscriptions")
    .update(update)
    .eq("razorpay_subscription_id", sub.id)
    .select("user_id");
  if (!data?.length && sub.notes?.user_id) {
    await admin.from("subscriptions").upsert({ user_id: sub.notes.user_id, razorpay_subscription_id: sub.id, ...update });
  }
  return NextResponse.json({ ok: true });
}
