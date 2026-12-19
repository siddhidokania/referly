"use client";

import { useEffect, useRef, useState } from "react";
import type { Job } from "@/lib/types";
import { SOURCE_LABEL, timeAgo } from "@/lib/format";
import { Button, Card, cx } from "./ui";

const THRESHOLD = 110;

/**
 * A stack of job cards. Swipe right (or tap Apply, or press →) to apply,
 * swipe left (or tap Skip, or press ←) to pass.
 */
export function SwipeDeck({
  jobs,
  disabled,
  disabledReason,
  connectGmail,
  onApply,
  onSkip,
}: {
  jobs: Job[];
  disabled: boolean;
  disabledReason?: string | null;
  /** Gmail isn't connected: show a Connect Gmail button instead of a greyed-out Apply. */
  connectGmail?: boolean;
  onApply: (job: Job) => void;
  onSkip: (job: Job) => void;
}) {
  const [dx, setDx] = useState(0);
  const [leaving, setLeaving] = useState<"left" | "right" | null>(null);
  const start = useRef<{ x: number; y: number; id: number } | null>(null);
  const top = jobs[0];
  const next = jobs[1];

  function decide(dir: "left" | "right") {
    if (!top || leaving) return;
    if (dir === "right" && disabled) {
      setDx(0);
      return;
    }
    setLeaving(dir);
    const job = top;
    // Let the card fly out, then hand it over. The next card takes its place.
    setTimeout(() => {
      if (dir === "right") onApply(job);
      else onSkip(job);
      setLeaving(null);
      setDx(0);
    }, 220);
  }

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = document.activeElement;
      if (el && ["INPUT", "TEXTAREA", "SELECT"].includes(el.tagName)) return;
      if (e.key === "ArrowRight") decide("right");
      if (e.key === "ArrowLeft") decide("left");
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  if (!top) {
    return (
      <Card className="px-6 py-16 text-center">
        <p className="text-sm font-medium text-zinc-900">You&apos;re all caught up</p>
        <p className="mt-1 text-sm text-zinc-500">Search again for new openings, or switch to the list to see everything.</p>
      </Card>
    );
  }

  const offset = leaving === "right" ? 600 : leaving === "left" ? -600 : dx;
  const hint = offset > 40 ? "apply" : offset < -40 ? "skip" : null;

  return (
    <div className="mx-auto w-full max-w-xl">
      <div className="relative h-[30rem] select-none">
        {next && (
          <div className="absolute inset-0 translate-y-3 scale-[0.97] opacity-70">
            <JobCard job={next} />
          </div>
        )}
        <div
          className={cx("absolute inset-0 touch-pan-y cursor-grab active:cursor-grabbing", (leaving || dx === 0) && "transition-transform duration-200 ease-out")}
          style={{ transform: `translateX(${offset}px) rotate(${offset / 22}deg)` }}
          onPointerDown={(e) => {
            if ((e.target as HTMLElement).closest("a,button")) return;
            start.current = { x: e.clientX, y: e.clientY, id: e.pointerId };
            (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
          }}
          onPointerMove={(e) => {
            if (!start.current || start.current.id !== e.pointerId) return;
            setDx(e.clientX - start.current.x);
          }}
          onPointerUp={() => {
            if (!start.current) return;
            start.current = null;
            if (dx > THRESHOLD) decide("right");
            else if (dx < -THRESHOLD) decide("left");
            else setDx(0);
          }}
          onPointerCancel={() => {
            start.current = null;
            setDx(0);
          }}
        >
          <JobCard job={top} hint={hint} />
        </div>
      </div>

      <div className="mt-6 flex items-center justify-center gap-3">
        <Button variant="secondary" className="h-11 w-32" onClick={() => decide("left")} aria-label="Skip this job">
          Skip
        </Button>
        {connectGmail ? (
          <a
            href="/api/gmail/connect"
            className="inline-flex h-11 w-40 items-center justify-center rounded-lg bg-zinc-900 text-sm font-medium text-white hover:bg-zinc-800"
          >
            Connect Gmail
          </a>
        ) : (
          <Button className="h-11 w-40" onClick={() => decide("right")} disabled={disabled} aria-label="Apply to this job">
            Apply
          </Button>
        )}
      </div>
      <p className="mt-3 text-center text-xs text-zinc-400">
        {disabled && disabledReason ? disabledReason : top.apply_email
            ? `Swipe right or tap Apply. We email your application and resume to ${top.poster_name || "the person who posted this"}.`
            : "Swipe right or tap Apply. We find a referrer, email them and fill the form for you."}
      </p>
    </div>
  );
}

function JobCard({ job, hint }: { job: Job; hint?: "apply" | "skip" | null }) {
  return (
    <div className="relative flex h-full flex-col overflow-hidden rounded-2xl border border-zinc-200 bg-white shadow-sm">
      {hint && (
        <span
          className={cx(
            "absolute top-5 z-10 rounded-md border-2 px-2.5 py-1 text-sm font-semibold uppercase tracking-wide",
            hint === "apply" ? "left-5 border-zinc-900 text-zinc-900" : "right-5 border-zinc-400 text-zinc-400",
          )}
        >
          {hint === "apply" ? "Apply" : "Skip"}
        </span>
      )}
      <div className="flex items-start gap-4 border-b border-zinc-100 p-6">
        <div className="grid h-12 w-12 shrink-0 place-items-center rounded-xl border border-zinc-200 bg-zinc-50 text-base font-semibold text-zinc-700">
          {job.company[0]?.toUpperCase()}
        </div>
        <div className="min-w-0 flex-1">
          <p className="text-lg font-semibold leading-snug text-zinc-900">{job.title}</p>
          <p className="mt-1 text-sm text-zinc-500">
            {[job.company, job.location, job.remote && !job.location?.toLowerCase().includes("remote") ? "Remote" : null].filter(Boolean).join(" · ")}
          </p>
        </div>
        <div className="shrink-0 text-right">
          <p className="text-2xl font-semibold tabular-nums text-zinc-900">{Math.round(job.score)}%</p>
          <p className="text-xs text-zinc-400">match</p>
        </div>
      </div>
      <div className="flex flex-wrap gap-1.5 px-6 pt-4">
        {job.apply_email && (
          <span className="rounded-md bg-zinc-900 px-2 py-0.5 text-xs font-medium text-white">Apply by email</span>
        )}
        {[SOURCE_LABEL[job.source], timeAgo(job.posted_at), job.salary].filter(Boolean).map((t) => (
          <span key={t} className="rounded-md bg-zinc-100 px-2 py-0.5 text-xs text-zinc-600">
            {t}
          </span>
        ))}
        {job.score_reasons.slice(0, 3).map((r) => (
          <span key={r} className="rounded-md border border-zinc-200 px-2 py-0.5 text-xs text-zinc-500">
            {r}
          </span>
        ))}
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto px-6 py-4 text-sm leading-6 text-zinc-600">
        <p className="whitespace-pre-line">{job.description?.slice(0, 1800) || "No description available."}</p>
      </div>
      {job.apply_url && (
        <div className="border-t border-zinc-100 px-6 py-3 text-right">
          <a href={job.apply_url} target="_blank" rel="noreferrer" className="text-sm text-zinc-500 hover:text-zinc-900">
            View original posting ↗
          </a>
        </div>
      )}
    </div>
  );
}
