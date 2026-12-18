import { NextResponse } from "next/server";
import { z } from "zod";
import { getUser } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { hmac, safeEqual } from "@/lib/razorpay";

const Body = z.object({
  razorpay_payment_id: z.string(),
  razorpay_subscription_id: z.string(),
  razorpay_signature: z.string(),
});

/** Confirms the Checkout payment right away; the webhook keeps the state in sync afterwards. */
export async function POST(req: Request) {
  const { user } = await getUser();
  if (!user) return NextResponse.json({ error: "Not signed in" }, { status: 401 });
  const input = Body.safeParse(await req.json());
  if (!input.success) return NextResponse.json({ error: "Bad request" }, { status: 400 });

  const { razorpay_payment_id, razorpay_subscription_id, razorpay_signature } = input.data;
  const expected = hmac(process.env.RAZORPAY_KEY_SECRET!, `${razorpay_payment_id}|${razorpay_subscription_id}`);
  if (!safeEqual(expected, razorpay_signature)) {
    return NextResponse.json({ error: "Payment could not be verified." }, { status: 400 });
  }

  const admin = createAdminClient();
  const { data: sub } = await admin.from("subscriptions").select("razorpay_subscription_id").eq("user_id", user.id).single();
  if (sub?.razorpay_subscription_id !== razorpay_subscription_id) {
    return NextResponse.json({ error: "Subscription mismatch." }, { status: 400 });
  }
  await admin
    .from("subscriptions")
    .update({
      status: "active",
      current_end: new Date(Date.now() + 14 * 864e5).toISOString(),
      updated_at: new Date().toISOString(),
    })
    .eq("user_id", user.id);
  return NextResponse.json({ ok: true });
}
