import "server-only";
import Razorpay from "razorpay";
import { createHmac, timingSafeEqual } from "crypto";

export function razorpay() {
  return new Razorpay({ key_id: process.env.RAZORPAY_KEY_ID!, key_secret: process.env.RAZORPAY_KEY_SECRET! });
}

export function safeEqual(a: string, b: string) {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

export function hmac(secret: string, payload: string) {
  return createHmac("sha256", secret).update(payload).digest("hex");
}
