import { NextResponse } from "next/server";
import { getUser } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { razorpay } from "@/lib/razorpay";

/** Creates a Razorpay subscription (₹199 every 2 weeks) for Checkout to collect. */
export async function POST() {
  const { user } = await getUser();
  if (!user) return NextResponse.json({ error: "Not signed in" }, { status: 401 });
  if (!process.env.RAZORPAY_PLAN_ID) return NextResponse.json({ error: "Billing is not configured." }, { status: 500 });

  try {
    const sub = await razorpay().subscriptions.create({
      plan_id: process.env.RAZORPAY_PLAN_ID,
      total_count: 26, // one year of 2-week cycles; renew after
      customer_notify: 1,
      notes: { user_id: user.id },
    });
    await createAdminClient()
      .from("subscriptions")
      .upsert({ user_id: user.id, razorpay_subscription_id: sub.id, status: "created", updated_at: new Date().toISOString() });
    return NextResponse.json({ subscriptionId: sub.id, keyId: process.env.RAZORPAY_KEY_ID, email: user.email });
  } catch (e) {
    console.error(e);
    return NextResponse.json({ error: "Couldn't start checkout. Try again." }, { status: 500 });
  }
}
