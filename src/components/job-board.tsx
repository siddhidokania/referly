"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import type { Application, Job } from "@/lib/types";
import { SOURCE_LABEL, timeAgo } from "@/lib/format";
import { ReviewDialog } from "./review-dialog";
import { SwipeDeck } from "./swipe-deck";
import { ActionsPanel } from "./actions-panel";
import { Alert, Button, Card, Input, Select, Spinner, cx } from "./ui";

// Off by default: Apply sends the referral email straight away. Users can turn on review.
const REVIEW_KEY = "review_before_send";
const VIEW_KEY = "job_view";
const REVIEW_EVENT = "review-pref";
function subscribeReview(cb: () => void) {
  window.addEventListener(REVIEW_EVENT, cb);
  window.addEventListener("storage", cb);
  return () => {
    window.removeEventListener(REVIEW_EVENT, cb);
    window.removeEventListener("storage", cb);
  };
}

type ApplyState = {
  status: "idle" | "working" | "sent" | "draft" | "error" | "need_contact";
  /** Live step while working: finding a person, writing the email, sending it. */
  stage?: "finding" | "writing" | "sending";
  contactLabel?: string;
  message?: string;
  suggestion?: { email: string; name: string; position: string | null; linkedin: string | null } | null;
  application?: Application;
};
type ManualContact = { contactEmail: string; contactName?: string; contactPosition?: string };

export function JobBoard({
  jobs,
  applications,
  gmailConnected,
  canSend,
  limitReason,
}: {
  jobs: Job[];
  applications: Application[];
  gmailConnected: boolean;
  canSend: boolean;
  limitReason: string | null;
}) {
  const router = useRouter();
  const params = useSearchParams();
  const [refreshing, setRefreshing] = useState(false);
  const [refreshError, setRefreshError] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [source, setSource] = useState("all");
  const [minScore, setMinScore] = useState(0);
  const [sort, setSort] = useState<"newest" | "best">("newest");
  const [open, setOpen] = useState<string | null>(null);
  const [dialog, setDialog] = useState<Application | null>(null);
  const [states, setStates] = useState<Record<string, ApplyState>>(() => {
    const init: Record<string, ApplyState> = {};
    for (const a of applications) {
      if (!a.job_id || init[a.job_id]) continue; // newest first
      const status = a.status === "sent" ? "sent" : a.status === "working" ? (Date.now() - new Date(a.created_at).getTime() < 5 * 60_000 ? "working" : "error") : !a.contact_email ? "need_contact" : a.status === "draft" ? "draft" : "error";
      init[a.job_id] = { status, application: a, message: status === "need_contact" ? `Add the email of someone at ${a.company} to send the referral request.` : a.error ?? undefined };
    }
    return init;
  });

  const review = useSyncExternalStore(subscribeReview, () => localStorage.getItem(REVIEW_KEY) === "1", () => false);
  const view = useSyncExternalStore(subscribeReview, () => (localStorage.getItem(VIEW_KEY) === "list" ? "list" : "cards"), () => "cards" as const);
  const setView = (v: "cards" | "list") => {
    localStorage.setItem(VIEW_KEY, v);
    window.dispatchEvent(new Event(REVIEW_EVENT));
  };
  const [skipped, setSkipped] = useState<Set<string>>(() => new Set());
  const [recent, setRecent] = useState<string[]>([]);
  const [actions, setActions] = useState<Application[]>(() =>
    applications.filter((a) => a.form_status === "needs_click" && !a.action_done),
  );

  const refresh = useCallback(async () => {
    setRefreshing(true);
    setRefreshError(null);
    let res: Response;
    let data: { error?: string; found?: number } = {};
    try {
      res = await fetch("/api/jobs/refresh", { method: "POST", signal: AbortSignal.timeout(120_000) });
      data = await res.json().catch(() => ({}));
    } catch (e) {
      setRefreshing(false);
      return setRefreshError(
        e instanceof DOMException && e.name === "TimeoutError"
          ? "The job search took more than 2 minutes and was stopped. Try again, or use fewer roles and locations."
          : "Couldn't reach the server. Check that it's still running, then try again.",
      );
    }
    setRefreshing(false);
    if (!res.ok) return setRefreshError(data.error ?? `Job search failed (server error ${res.status}). Check the terminal running the app for details.`);
    if (data.error) setRefreshError(data.error); // ran fine but found nothing
    router.replace("/dashboard");
    router.refresh();
  }, [router]);

  const autoRan = useRef(false);
  useEffect(() => {
    if (autoRan.current) return;
    if (params.get("refresh") === "1" || jobs.length === 0) {
      autoRan.current = true;
      void Promise.resolve().then(refresh);
    }
  }, [params, jobs.length, refresh]);

  // The collector keeps adding jobs in the background. Pick them up while the page is open.
  useEffect(() => {
    const id = setInterval(() => {
      if (document.visibilityState === "visible" && !refreshing) router.refresh();
    }, 60_000);
    return () => clearInterval(id);
  }, [router, refreshing]);

  const filtered = useMemo(() => {
    const q = query.toLowerCase();
    const time = (j: Job) => new Date(j.posted_at ?? j.created_at).getTime() || 0;
    return jobs
      .filter(
        (j) =>
          (source === "all" || j.source === source || (source === "direct" && Boolean(j.apply_email))) &&
          j.score >= minScore &&
          (!q || `${j.title} ${j.company} ${j.location}`.toLowerCase().includes(q)),
      )
      .sort((a, b) => (sort === "newest" ? time(b) - time(a) : b.score - a.score));
  }, [jobs, query, source, minScore, sort]);

  async function apply(job: Job, manual?: ManualContact) {
    askNotificationPermission();
    setRecent((r) => [job.id, ...r.filter((id) => id !== job.id)].slice(0, 8));
    setStates((s) => ({ ...s, [job.id]: { status: "working", stage: "finding" } }));
    let ok = false;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    let data: any = { error: "Something went wrong" };
    try {
      const res = await fetch("/api/apply", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        // A typed-in contact always opens the draft first, so the user sees who it goes to.
        body: JSON.stringify({ jobId: job.id, autoSend: !review && !manual, ...manual }),
      });
      if (res.headers.get("content-type")?.includes("ndjson") && res.body) {
        // Live progress: one JSON object per line, the last one has final: true.
        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        let buf = "";
        for (;;) {
          const { value, done } = await reader.read();
          if (done) break;
          buf += decoder.decode(value, { stream: true });
          let nl: number;
          while ((nl = buf.indexOf("\n")) >= 0) {
            const line = buf.slice(0, nl).trim();
            buf = buf.slice(nl + 1);
            if (!line) continue;
            const ev = JSON.parse(line);
            if (ev.final) {
              data = ev;
              ok = ev.httpStatus >= 200 && ev.httpStatus < 300;
            } else if (ev.stage) {
              setStates((s) => ({ ...s, [job.id]: { status: "working", stage: ev.stage, contactLabel: ev.contact ?? s[job.id]?.contactLabel } }));
            }
          }
        }
      } else {
        ok = res.ok;
        data = await res.json().catch(() => ({ error: `Something went wrong (server error ${res.status})` }));
      }
    } catch {
      data = { error: "Couldn't reach the server. Check that it's still running, then try again." };
    }
    const app = data.application as Application | undefined;
    if (app?.form_status === "needs_click" && !app.action_done) {
      setActions((list) => [app, ...list.filter((x) => x.id !== app.id)]);
      notify(`Finish applying: ${job.title}`, app.form_note ?? `${job.company} needs your click to finish the application.`);
    } else if (app?.form_status === "submitted") {
      notify(`Applied: ${job.title}`, app.form_note ?? "Application form submitted.");
    }
    if (!ok) {
      const status = data.code === "need_contact" ? "need_contact" : "error";
      setStates((s) => ({ ...s, [job.id]: { status, message: data.error, application: app, suggestion: data.suggestion ?? null } }));
      return;
    }
    const a = data.application as Application;
    if (a.status === "draft") {
      setStates((s) => ({ ...s, [job.id]: { status: "draft", application: a } }));
      setDialog(a);
    } else {
      setStates((s) => ({ ...s, [job.id]: { status: "sent", application: a } }));
      router.refresh();
    }
  }

  const blocked = !gmailConnected || !canSend;

  async function skip(job: Job) {
    setSkipped((s) => new Set(s).add(job.id));
    await fetch(`/api/jobs/${job.id}/skip`, { method: "POST" }).catch(() => {});
  }

  const deck = filtered.filter((j) => !states[j.id] && !skipped.has(j.id));
  const recentJobs = recent.map((id) => jobs.find((j) => j.id === id)).filter((j): j is Job => Boolean(j));

  return (
    <div>
      <div className="mb-8 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-zinc-900">Your matches</h1>
          <p className="mt-1 text-sm text-zinc-500">
            {jobs.length
              ? `${jobs.length} openings, ${sort === "newest" ? "newest" : "best fit"} first. New jobs show up here on their own.`
              : "We'll search as soon as your profile is ready."}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <div className="flex rounded-lg border border-zinc-200 p-0.5 text-sm">
            {(["cards", "list"] as const).map((v) => (
              <button
                key={v}
                onClick={() => setView(v)}
                className={cx("rounded-md px-3 py-1.5 capitalize", view === v ? "bg-zinc-900 text-white" : "text-zinc-600 hover:text-zinc-900")}
              >
                {v}
              </button>
            ))}
          </div>
          <Button variant="secondary" onClick={refresh} disabled={refreshing}>
            {refreshing ? <Spinner /> : <RefreshIcon />}
            {refreshing ? "Searching…" : "Find new jobs"}
          </Button>
        </div>
      </div>

      <ActionsPanel items={actions} onDone={(id) => setActions((list) => list.filter((a) => a.id !== id))} />

      <div className="mb-6 space-y-3">
        {!gmailConnected && (
          <Alert>
            Connect your Gmail so applications and referral emails go from your own address.{" "}
            <a href="/api/gmail/connect" className="font-medium text-zinc-900 underline underline-offset-2">
              Connect Gmail
            </a>
          </Alert>
        )}
        {gmailConnected && !canSend && limitReason && (
          <Alert>
            {limitReason}{" "}
            <Link href="/settings#billing" className="font-medium text-zinc-900 underline underline-offset-2">
              Upgrade for ₹199
            </Link>
          </Alert>
        )}
        {refreshError && <Alert tone="error">{refreshError}</Alert>}
      </div>

      <div className="mb-4 flex flex-col gap-2 sm:flex-row sm:items-center">
        <Input placeholder="Search title, company or city" value={query} onChange={(e) => setQuery(e.target.value)} className="sm:max-w-xs" />
        <Select value={source} onChange={(e) => setSource(e.target.value)} className="sm:w-44">
          <option value="all">All sources</option>
          <option value="google_jobs">Google Jobs</option>
          <option value="jsearch">Job boards</option>
          <option value="linkedin_post">LinkedIn posts</option>
          <option value="x_post">X posts</option>
          <option value="company_site">Company careers pages</option>
          <option value="direct">Apply by email</option>
        </Select>
        <Select value={sort} onChange={(e) => setSort(e.target.value as "newest" | "best")} className="sm:w-36">
          <option value="newest">Newest first</option>
          <option value="best">Best fit first</option>
        </Select>
        <Select value={minScore} onChange={(e) => setMinScore(Number(e.target.value))} className="sm:w-40">
          <option value={0}>Any match</option>
          <option value={50}>50%+ match</option>
          <option value={70}>70%+ match</option>
        </Select>
        <label className="flex cursor-pointer items-center gap-2 text-sm text-zinc-600 sm:ml-auto">
          <input
            type="checkbox"
            checked={review}
            onChange={(e) => {
              localStorage.setItem(REVIEW_KEY, e.target.checked ? "1" : "0");
              window.dispatchEvent(new Event(REVIEW_EVENT));
            }}
            className="h-4 w-4 rounded border-zinc-300 accent-zinc-900"
          />
          Review emails before sending
        </label>
      </div>

      {refreshing && jobs.length === 0 ? (
        <Card className="flex flex-col items-center px-6 py-20 text-center">
          <Spinner />
          <p className="mt-4 text-sm font-medium text-zinc-900">Searching job boards, Google Jobs and LinkedIn posts…</p>
          <p className="mt-1 text-sm text-zinc-500">This takes up to a minute the first time.</p>
        </Card>
      ) : view === "cards" ? (
        <div className="space-y-8">
          <SwipeDeck
            jobs={deck}
            disabled={blocked && !review}
            disabledReason={!gmailConnected ? "Connect your Gmail to apply. Emails are sent from your own address." : limitReason}
            connectGmail={!gmailConnected && !review}
            onApply={(job) => apply(job)}
            onSkip={skip}
          />
          {recentJobs.length > 0 && (
            <Card className="divide-y divide-zinc-100">
              <div className="flex items-center justify-between px-5 py-3">
                <p className="text-xs font-medium uppercase tracking-wide text-zinc-400">Applied just now</p>
                <Link href="/applications" className="text-xs text-zinc-500 hover:text-zinc-900">
                  All applications →
                </Link>
              </div>
              {recentJobs.map((job) => {
                const st = states[job.id] ?? { status: "idle" };
                return (
                  <div key={job.id} className="px-5 py-3">
                    <div className="flex items-center justify-between gap-3">
                      <div className="min-w-0">
                        <p className="truncate text-sm font-medium text-zinc-900">{job.title}</p>
                        <p className="truncate text-sm text-zinc-500">{job.company}</p>
                      </div>
                      <ApplyButton state={st} disabled={blocked && !review} connectGmail={!gmailConnected && !review} reason={limitReason} onApply={() => apply(job)} onReview={() => st.application && setDialog(st.application)} />
                    </div>
                    <StatusLine state={st} job={job} />
                    {st.status === "need_contact" && (
                      <ContactForm
                        message={st.message}
                        suggestion={st.suggestion}
                        onCancel={() => setStates((s) => ({ ...s, [job.id]: { status: "idle" } }))}
                        onSubmit={(c) => apply(job, c)}
                      />
                    )}
                  </div>
                );
              })}
            </Card>
          )}
        </div>
      ) : filtered.length === 0 ? (
        <Card className="px-6 py-16 text-center">
          <p className="text-sm font-medium text-zinc-900">No jobs match these filters</p>
          <p className="mt-1 text-sm text-zinc-500">Try clearing the filters, or search again for new openings.</p>
        </Card>
      ) : (
        <Card className="divide-y divide-zinc-100 overflow-hidden">
          {filtered.map((job) => {
            const st = states[job.id] ?? { status: "idle" };
            const expanded = open === job.id;
            return (
              <div key={job.id} className="px-5 py-4">
                <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
                  <button className="flex min-w-0 flex-1 items-start gap-4 text-left" onClick={() => setOpen(expanded ? null : job.id)}>
                    <div className="grid h-10 w-10 shrink-0 place-items-center rounded-lg border border-zinc-200 bg-zinc-50 text-sm font-semibold text-zinc-700">
                      {job.company[0]?.toUpperCase()}
                    </div>
                    <div className="min-w-0">
                      <p className="truncate text-sm font-medium text-zinc-900">{job.title}</p>
                      <p className="mt-0.5 truncate text-sm text-zinc-500">
                        {[job.company, job.location, job.remote && !job.location?.toLowerCase().includes("remote") ? "Remote" : null, timeAgo(job.posted_at)]
                          .filter(Boolean)
                          .join(" · ")}
                      </p>
                      {(job.apply_email || job.score_reasons.length > 0) && (
                        <p className="mt-1.5 truncate text-xs text-zinc-400">
                          {[job.apply_email ? "Apply by email to the poster" : null, ...job.score_reasons].filter(Boolean).join("  ·  ")}
                        </p>
                      )}
                    </div>
                  </button>
                  <div className="flex shrink-0 items-center gap-3 pl-14 md:pl-0">
                    <ScoreRing score={job.score} />
                    {job.apply_url && (
                      <a href={job.apply_url} target="_blank" rel="noreferrer" className="text-sm text-zinc-500 hover:text-zinc-900">
                        View
                      </a>
                    )}
                    <ApplyButton state={st} disabled={blocked && !review} connectGmail={!gmailConnected && !review} reason={limitReason} onApply={() => apply(job)} onReview={() => st.application && setDialog(st.application)} />
                  </div>
                </div>
                <div className="pl-14">
                  <StatusLine state={st} job={job} />
                </div>
                {st.status === "need_contact" && (
                  <ContactForm
                    message={st.message}
                    suggestion={st.suggestion}
                    onCancel={() => setStates((s) => ({ ...s, [job.id]: { status: "idle" } }))}
                    onSubmit={(c) => apply(job, c)}
                  />
                )}
                {expanded && (
                  <div className="mt-4 rounded-lg bg-zinc-50 p-4 pl-14 text-sm leading-6 text-zinc-600 md:ml-14 md:pl-4">
                    <p className="mb-2 text-xs text-zinc-400">
                      {SOURCE_LABEL[job.source]}
                      {job.salary ? ` · ${job.salary}` : ""}
                    </p>
                    <p className="line-clamp-[10] whitespace-pre-line">{job.description || "No description available."}</p>
                  </div>
                )}
              </div>
            );
          })}
        </Card>
      )}

      {dialog && (
        <ReviewDialog
          application={dialog}
          onClose={() => setDialog(null)}
          onSent={(a) => {
            if (a.job_id) setStates((s) => ({ ...s, [a.job_id!]: { status: "sent", application: a } }));
            setDialog(null);
            router.refresh();
          }}
        />
      )}
    </div>
  );
}

function askNotificationPermission() {
  if (typeof Notification !== "undefined" && Notification.permission === "default") void Notification.requestPermission();
}

function notify(title: string, body: string) {
  if (typeof Notification === "undefined" || Notification.permission !== "granted") return;
  try {
    new Notification(title, { body });
  } catch {
    // Some mobile browsers only allow notifications from a service worker.
  }
}

function StatusLine({ state, job }: { state: ApplyState; job: Job }) {
  const a = state.application;
  if (state.status === "working") return <ProgressSteps state={state} job={job} />;
  const lines: React.ReactNode[] = [];
  if (state.status === "sent" && a) {
    lines.push(
      <span key="sent">
        {a.contact_source === "job_post" || a.contact_position?.toLowerCase().includes("inbox") ? "Application emailed to" : "Referral request sent to"} {a.contact_name || a.contact_email}
        {a.contact_position ? ` (${a.contact_position})` : ""}
        {a.contact_linkedin && (
          <>
            {" "}
            <a href={a.contact_linkedin} target="_blank" rel="noreferrer" className="underline underline-offset-2">
              LinkedIn
            </a>
          </>
        )}
        {a.email_guessed ? ". The address is our best guess from the company's email format, so it may bounce." : "."}
      </span>,
    );
  }
  if (state.status === "error" && state.message) lines.push(<span key="err" className="text-red-600">{state.message}</span>);
  if (a?.form_status === "submitted") lines.push(<span key="form">{a.form_note ?? "Application form submitted."}</span>);
  if (a?.form_status === "needs_click" && a.form_url)
    lines.push(
      <span key="click">
        {a.form_note}{" "}
        <a href={a.form_url} target="_blank" rel="noreferrer" className="font-medium text-zinc-900 underline underline-offset-2">
          Open and submit
        </a>
      </span>,
    );
  if (!lines.length) return null;
  return (
    <div className="mt-2 space-y-1 text-sm text-zinc-500">
      {lines.map((l, i) => (
        <p key={i}>{l}</p>
      ))}
    </div>
  );
}

const STEPS = [
  { id: "finding", label: "Finding a person" },
  { id: "writing", label: "Writing email" },
  { id: "sending", label: "Sending" },
] as const;

/** Finding a person → Writing email → Sending, with the current step highlighted. */
function ProgressSteps({ state, job }: { state: ApplyState; job: Job }) {
  const current = STEPS.findIndex((s) => s.id === (state.stage ?? "finding"));
  const detail =
    state.stage === "sending"
      ? "Sending from your Gmail…"
      : state.stage === "writing"
        ? `Writing your email${state.contactLabel ? ` to ${state.contactLabel}` : ""}…`
        : `Looking for someone at ${job.company} and checking the application page…`;
  return (
    <div className="mt-2">
      <ol className="flex flex-wrap items-center gap-2 text-xs">
        {STEPS.map((s, i) => (
          <li key={s.id} className="flex items-center gap-2">
            <span
              className={cx(
                "inline-flex items-center gap-1.5 rounded-md px-2 py-0.5",
                i < current ? "bg-zinc-100 text-zinc-500" : i === current ? "bg-zinc-900 text-white" : "border border-zinc-200 text-zinc-400",
              )}
            >
              {i === current && <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-white" />}
              {s.label}
            </span>
            {i < STEPS.length - 1 && <span className="text-zinc-300">→</span>}
          </li>
        ))}
      </ol>
      <p className="mt-1.5 text-sm text-zinc-500">{detail}</p>
    </div>
  );
}

function ApplyButton({
  state,
  disabled,
  onApply,
  onReview,
  connectGmail,
  reason,
}: {
  state: ApplyState;
  disabled: boolean;
  onApply: () => void;
  onReview: () => void;
  connectGmail?: boolean;
  reason?: string | null;
}) {
  if (connectGmail && (state.status === "idle" || state.status === "error"))
    return (
      <a
        href="/api/gmail/connect"
        title="Connect your Gmail to apply"
        className="inline-flex h-9 items-center rounded-lg border border-zinc-200 bg-white px-3 text-sm font-medium text-zinc-900 hover:border-zinc-300"
      >
        Connect Gmail
      </a>
    );
  if (state.status === "sent")
    return (
      <span className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-zinc-100 px-3 text-sm font-medium text-zinc-600">
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
          <path d="M5 13l4 4L19 7" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
        Sent
      </span>
    );
  if (state.status === "need_contact")
    return (
      <span className="inline-flex h-9 items-center rounded-lg bg-zinc-100 px-3 text-sm font-medium text-zinc-600">
        Add contact
      </span>
    );
  if (state.status === "draft")
    return (
      <Button variant="secondary" className="h-9" onClick={onReview}>
        Review draft
      </Button>
    );
  return (
    <Button className={cx("h-9 min-w-24")} onClick={onApply} disabled={disabled || state.status === "working"} title={disabled && reason ? reason : undefined}>
      {state.status === "working" ? (
        <>
          <Spinner /> Applying
        </>
      ) : state.status === "error" ? (
        "Retry"
      ) : (
        "Apply"
      )}
    </Button>
  );
}

function ContactForm({
  message,
  suggestion,
  onCancel,
  onSubmit,
}: {
  message?: string;
  suggestion?: ApplyState["suggestion"];
  onCancel: () => void;
  onSubmit: (c: ManualContact) => void;
}) {
  const [email, setEmail] = useState(suggestion?.email ?? "");
  const [name, setName] = useState(suggestion?.name ?? "");
  const [position, setPosition] = useState(suggestion?.position ?? "");
  return (
    <form
      className="mt-3 space-y-3 rounded-lg border border-zinc-200 p-4 md:ml-14"
      onSubmit={(e) => {
        e.preventDefault();
        onSubmit({ contactEmail: email.trim(), contactName: name.trim() || undefined, contactPosition: position.trim() || undefined });
      }}
    >
      <p className="text-sm text-zinc-600">
        {message}
        {suggestion?.linkedin ? (
          <>
            {" "}
            <a href={suggestion.linkedin} target="_blank" rel="noreferrer" className="font-medium text-zinc-900 underline underline-offset-2">
              Their LinkedIn
            </a>
          </>
        ) : (
          " Tip: find an employee or recruiter on LinkedIn, then guess their work email (often firstname@company.com)."
        )}
      </p>
      <div className="grid gap-2 sm:grid-cols-3">
        <Input type="email" required placeholder="Email, e.g. priya@acme.com" value={email} onChange={(e) => setEmail(e.target.value)} />
        <Input placeholder="Their name (optional)" value={name} onChange={(e) => setName(e.target.value)} />
        <Input placeholder="Their role (optional)" value={position} onChange={(e) => setPosition(e.target.value)} />
      </div>
      <div className="flex gap-2">
        <Button type="submit" className="h-9">
          Write email
        </Button>
        <Button type="button" variant="ghost" className="h-9" onClick={onCancel}>
          Cancel
        </Button>
      </div>
    </form>
  );
}

function ScoreRing({ score }: { score: number }) {
  const r = 15;
  const c = 2 * Math.PI * r;
  return (
    <div className="relative grid h-10 w-10 place-items-center" title={`${score}% match`}>
      <svg width="40" height="40" className="-rotate-90">
        <circle cx="20" cy="20" r={r} fill="none" stroke="#f4f4f5" strokeWidth="3" />
        <circle cx="20" cy="20" r={r} fill="none" stroke="#18181b" strokeWidth="3" strokeDasharray={c} strokeDashoffset={c - (c * score) / 100} strokeLinecap="round" />
      </svg>
      <span className="absolute text-[11px] font-semibold tabular-nums text-zinc-900">{Math.round(score)}</span>
    </div>
  );
}

function RefreshIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
      <path d="M4 4v5h5M20 20v-5h-5M5.6 15a7 7 0 0011.8 2.4L20 15M4 9l2.6-2.4A7 7 0 0118.4 9" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}
