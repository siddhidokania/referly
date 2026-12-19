"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import type { Application } from "@/lib/types";
import { timeAgo } from "@/lib/format";
import { ButtonLink, Card, cx } from "./ui";

export type PipelineItem = Application & { posted_at: string | null };

const NUDGE_DAYS = 3;
const OLD_POSTING_DAYS = 14;

const days = (iso: string | null) => (iso ? (Date.now() - new Date(iso).getTime()) / 864e5 : 0);

function section(a: PipelineItem): "progress" | "you" | "sent" | "failed" {
  if (a.status === "working") return days(a.created_at) * 24 * 60 > 5 ? "failed" : "progress";
  if (a.status === "sent") return "sent";
  if (a.status === "failed") return "failed";
  return "you"; // a draft to review, or no one found yet
}

/**
 * Applications grouped like a pipeline: In progress → Needs you → Sent, plus Failed.
 * Each one keeps a link to the job site and an "Applied there" switch, because the
 * referral email doesn't submit the company's own application form.
 */
export function ApplicationsPipeline({ items: initial }: { items: PipelineItem[] }) {
  const router = useRouter();
  // Optimistic "Applied there" changes on top of what the server sent.
  const [applied, setApplied] = useState<Record<string, boolean>>({});
  const items = initial.map((a) => (a.id in applied ? { ...a, action_done: applied[a.id] } : a));

  const working = items.some((a) => section(a) === "progress");
  useEffect(() => {
    if (!working) return;
    const t = setInterval(() => router.refresh(), 4000);
    return () => clearInterval(t);
  }, [working, router]);

  async function toggleApplied(a: PipelineItem) {
    const done = !a.action_done;
    setApplied((m) => ({ ...m, [a.id]: done }));
    const res = await fetch(`/api/applications/${a.id}/done`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ done }),
    }).catch(() => null);
    if (!res?.ok) setApplied((m) => ({ ...m, [a.id]: !done }));
  }

  if (!items.length) {
    return (
      <Card className="px-6 py-16 text-center">
        <p className="text-sm font-medium text-zinc-900">No applications yet</p>
        <p className="mt-1 text-sm text-zinc-500">Swipe right or tap Apply on a job and it shows up here.</p>
        <ButtonLink href="/dashboard" className="mt-6">
          Browse jobs
        </ButtonLink>
      </Card>
    );
  }

  const groups = [
    { id: "progress", title: "In progress", hint: "Finding a person and writing your email." },
    { id: "you", title: "Needs you", hint: "Add a contact or review the draft on the Jobs page." },
    { id: "sent", title: "Sent", hint: "Emailed from your Gmail. Replies arrive in your inbox." },
    { id: "failed", title: "Failed", hint: "Something went wrong. Try Apply again on the Jobs page." },
  ] as const;

  return (
    <div className="space-y-8">
      <ol className="flex flex-wrap gap-2 text-sm">
        {groups.map((g) => {
          const n = items.filter((a) => section(a) === g.id).length;
          return (
            <li key={g.id} className={cx("rounded-lg border px-3 py-1.5", n ? "border-zinc-300 text-zinc-900" : "border-zinc-200 text-zinc-400")}>
              {g.title} <span className="ml-1 tabular-nums text-zinc-500">{n}</span>
            </li>
          );
        })}
      </ol>

      {groups.map((g) => {
        const list = items.filter((a) => section(a) === g.id);
        if (!list.length) return null;
        return (
          <section key={g.id}>
            <div className="mb-3">
              <h2 className="text-sm font-semibold text-zinc-900">{g.title}</h2>
              <p className="text-sm text-zinc-500">{g.hint}</p>
            </div>
            <Card className="divide-y divide-zinc-100">
              {list.map((a) => (
                <Row key={a.id} a={a} onToggle={() => toggleApplied(a)} />
              ))}
            </Card>
          </section>
        );
      })}
    </div>
  );
}

function Row({ a, onToggle }: { a: PipelineItem; onToggle: () => void }) {
  const [showEmail, setShowEmail] = useState(false);
  const isApplication = a.contact_source === "job_post" || a.contact_position?.toLowerCase().includes("inbox");
  const jobLink = a.form_url || a.apply_url;
  const sentDays = days(a.sent_at);
  const postedDays = days(a.posted_at);
  // The email was the application itself (sent to the poster or a careers inbox): nothing else to apply to.
  const needsSiteApply = Boolean(jobLink) && !(a.status === "sent" && isApplication && a.form_status !== "needs_click");
  const nudge =
    a.status === "sent" && needsSiteApply && !a.action_done
      ? sentDays >= NUDGE_DAYS
        ? `No reply after ${Math.floor(sentDays)} days? Apply directly on the job site now.`
        : a.posted_at && postedDays >= OLD_POSTING_DAYS
          ? `This posting is ${Math.floor(postedDays)} days old, so apply directly now instead of waiting for a reply.`
          : null
      : null;

  return (
    <div className="px-5 py-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0">
          <p className="font-medium text-zinc-900">{a.job_title}</p>
          <p className="text-sm text-zinc-500">
            {a.company}
            {a.status === "working" && " · working on it…"}
            {a.status === "sent" &&
              ` · ${isApplication ? "Application" : "Referral request"} sent to ${a.contact_name || a.contact_email}${a.contact_position ? ` (${a.contact_position})` : ""} ${timeAgo(a.sent_at) ?? ""}`}
          </p>
          {a.email_guessed && a.status === "sent" && <p className="mt-0.5 text-xs text-zinc-400">Email guessed from the company&apos;s format</p>}
          {a.error && <p className="mt-1 text-sm text-red-600">{a.error}</p>}
          {a.form_status === "submitted" && <p className="mt-1 text-sm text-zinc-500">{a.form_note ?? "Application form submitted."}</p>}
          {nudge && <p className="mt-2 rounded-md bg-zinc-100 px-2.5 py-1.5 text-sm text-zinc-700">{nudge}</p>}
        </div>
        <div className="flex shrink-0 flex-wrap items-center gap-2">
          {a.body && (
            <button onClick={() => setShowEmail((v) => !v)} className="h-9 px-2 text-sm text-zinc-500 hover:text-zinc-900">
              {showEmail ? "Hide email" : "View email"}
            </button>
          )}
          {needsSiteApply && jobLink && (
            <a
              href={jobLink}
              target="_blank"
              rel="noreferrer"
              className="inline-flex h-9 items-center rounded-lg border border-zinc-200 px-3 text-sm font-medium text-zinc-900 hover:border-zinc-300"
            >
              Apply on job site ↗
            </a>
          )}
          {needsSiteApply && a.status !== "working" && (
            <button
              onClick={onToggle}
              role="switch"
              aria-checked={Boolean(a.action_done)}
              className={cx(
                "inline-flex h-9 items-center gap-1.5 rounded-lg px-3 text-sm font-medium",
                a.action_done ? "bg-zinc-900 text-white" : "bg-zinc-100 text-zinc-700 hover:bg-zinc-200",
              )}
            >
              {a.action_done ? "✓ Applied there" : "Mark as applied"}
            </button>
          )}
          {a.status !== "sent" && a.status !== "working" && (
            <Link href="/dashboard" className="h-9 px-2 text-sm leading-9 text-zinc-500 hover:text-zinc-900">
              Open in Jobs
            </Link>
          )}
        </div>
      </div>
      {showEmail && a.body && (
        <div className="mt-3 rounded-lg bg-zinc-50 p-4 text-sm">
          <p className="font-medium text-zinc-900">{a.subject}</p>
          <p className="mt-2 whitespace-pre-line leading-6 text-zinc-600">{a.body}</p>
        </div>
      )}
    </div>
  );
}
