"use client";

import Script from "next/script";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Alert, Button, Spinner } from "./ui";

declare global {
  interface Window {
    Razorpay?: new (options: Record<string, unknown>) => { open: () => void };
  }
}

export function GmailControls({ email }: { email: string | null }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  if (!email && email !== "") {
    return (
      <a href="/api/gmail/connect" className="inline-flex h-10 items-center rounded-lg bg-zinc-900 px-4 text-sm font-medium text-white hover:bg-zinc-800">
        Connect Gmail
      </a>
    );
  }
  return (
    <Button
      variant="secondary"
      disabled={busy}
      onClick={async () => {
        setBusy(true);
        await fetch("/api/gmail/disconnect", { method: "POST" });
        setBusy(false);
        router.refresh();
      }}
    >
      {busy && <Spinner />}
      Disconnect
    </Button>
  );
}

export function AlertsToggle({ initial, canEmail }: { initial: boolean; canEmail: boolean }) {
  const [on, setOn] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-center justify-between gap-4">
        <div>
          <p className="text-sm font-medium text-zinc-900">Email me new matches</p>
          <p className="text-sm text-zinc-500">
            {canEmail ? "Sent to your connected Gmail when new jobs match your profile." : "Connect Gmail above to get these emails."}
          </p>
        </div>
        <button
          type="button"
          role="switch"
          aria-checked={on}
          aria-label="Email me new matches"
          disabled={busy}
          onClick={async () => {
            const next = !on;
            setOn(next);
            setBusy(true);
            setError(null);
            const res = await fetch("/api/alerts", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ enabled: next }),
            });
            setBusy(false);
            if (!res.ok) {
              setOn(!next);
              setError("Couldn't save. Try again.");
            }
          }}
          className={`relative h-6 w-11 shrink-0 rounded-full transition-colors ${on ? "bg-zinc-900" : "bg-zinc-200"}`}
        >
          <span className={`absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition-all ${on ? "left-[1.375rem]" : "left-0.5"}`} />
        </button>
      </div>
      {error && <Alert tone="error">{error}</Alert>}
    </div>
  );
}

export function UpgradeButton() {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function upgrade() {
    setBusy(true);
    setError(null);
    const res = await fetch("/api/billing/subscribe", { method: "POST" });
    const data = await res.json();
    if (!res.ok || !window.Razorpay) {
      setBusy(false);
      return setError(data.error ?? "Checkout failed to load. Refresh and try again.");
    }
    const rzp = new window.Razorpay({
      key: data.keyId,
      subscription_id: data.subscriptionId,
      name: "Referly Pro",
      description: "₹199 every 2 weeks",
      prefill: { email: data.email },
      theme: { color: "#18181b" },
      modal: { ondismiss: () => setBusy(false) },
      handler: async (resp: Record<string, string>) => {
        const v = await fetch("/api/billing/verify", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(resp),
        });
        setBusy(false);
        if (!v.ok) return setError((await v.json()).error);
        router.refresh();
      },
    });
    rzp.open();
  }

  return (
    <div className="space-y-3">
      <Script src="https://checkout.razorpay.com/v1/checkout.js" strategy="lazyOnload" />
      <Button onClick={upgrade} disabled={busy}>
        {busy && <Spinner />}
        Upgrade for ₹199 / 2 weeks
      </Button>
      {error && <Alert tone="error">{error}</Alert>}
    </div>
  );
}
