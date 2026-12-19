import "server-only";

/**
 * Checks whether an email address can receive mail before we send to it.
 *
 * Uses the first verification service whose key is set. All have free credits and
 * accept a sign-up without a card (check their current terms):
 *  - BOUNCER_API_KEY    usebouncer.com
 *  - EMAILABLE_API_KEY  emailable.com
 *  - ZEROBOUNCE_API_KEY zerobounce.net
 *  - HUNTER_API_KEY     hunter.io
 *
 * With no key, nothing is checked and callers keep the address marked as a guess.
 */

/**
 * valid: the mailbox exists.
 * invalid: it doesn't; never send.
 * accept_all: the company accepts every address, so we can't tell; may still bounce.
 * unknown: the service couldn't decide, or no service is set up.
 */
export type Verdict = "valid" | "invalid" | "accept_all" | "unknown";

export type Verifier = "bouncer" | "emailable" | "zerobounce" | "hunter";

export function verifierName(): Verifier | null {
  if (process.env.BOUNCER_API_KEY?.trim()) return "bouncer";
  if (process.env.EMAILABLE_API_KEY?.trim()) return "emailable";
  if (process.env.ZEROBOUNCE_API_KEY?.trim()) return "zerobounce";
  if (process.env.HUNTER_API_KEY?.trim()) return "hunter";
  return null;
}

const TIMEOUT = 15_000;

async function getJson(url: string, headers: Record<string, string> = {}) {
  const res = await fetch(url, { headers, cache: "no-store", signal: AbortSignal.timeout(TIMEOUT) });
  if (res.status === 401 || res.status === 402 || res.status === 403 || res.status === 429) {
    throw new Error(`verifier ${res.status}`); // bad key, out of credits or rate limited
  }
  if (!res.ok) return null;
  return (await res.json()) as Record<string, unknown>;
}

export async function verifyEmail(email: string): Promise<Verdict> {
  const which = verifierName();
  if (!which) return "unknown";
  try {
    switch (which) {
      case "bouncer": {
        const d = await getJson(`https://api.usebouncer.com/v1.1/email/verify?${new URLSearchParams({ email, timeout: "10" })}`, {
          "x-api-key": process.env.BOUNCER_API_KEY!.trim(),
        });
        const status = String(d?.status ?? "");
        const acceptAll = (d?.domain as { acceptAll?: string } | undefined)?.acceptAll === "yes";
        if (status === "deliverable") return acceptAll ? "accept_all" : "valid";
        if (status === "undeliverable") return "invalid";
        if (status === "risky" && acceptAll) return "accept_all";
        return "unknown";
      }
      case "emailable": {
        const d = await getJson(
          `https://api.emailable.com/v1/verify?${new URLSearchParams({ email, api_key: process.env.EMAILABLE_API_KEY!.trim() })}`,
        );
        const state = String(d?.state ?? "");
        if (d?.accept_all === true && state !== "undeliverable") return "accept_all";
        if (state === "deliverable") return "valid";
        if (state === "undeliverable") return "invalid";
        return "unknown";
      }
      case "zerobounce": {
        const d = await getJson(
          `https://api.zerobounce.net/v2/validate?${new URLSearchParams({ api_key: process.env.ZEROBOUNCE_API_KEY!.trim(), email, ip_address: "" })}`,
        );
        const status = String(d?.status ?? "");
        if (status === "valid") return "valid";
        if (status === "catch-all") return "accept_all";
        if (["invalid", "spamtrap", "abuse", "do_not_mail"].includes(status)) return "invalid";
        return "unknown";
      }
      case "hunter": {
        const d = await getJson(
          `https://api.hunter.io/v2/email-verifier?${new URLSearchParams({ email, api_key: process.env.HUNTER_API_KEY!.trim() })}`,
        );
        const status = String((d?.data as { status?: string } | undefined)?.status ?? "");
        if (status === "valid") return "valid";
        if (status === "accept_all") return "accept_all";
        if (status === "invalid") return "invalid";
        return "unknown";
      }
    }
  } catch (e) {
    console.error("Email verification failed", which, e);
    return "unknown";
  }
}
