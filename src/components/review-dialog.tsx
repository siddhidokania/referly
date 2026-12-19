"use client";

import { useEffect, useState } from "react";
import type { Application } from "@/lib/types";
import { Alert, Button, Field, Input, Spinner, Textarea } from "./ui";

export function ReviewDialog({
  application,
  onClose,
  onSent,
}: {
  application: Application;
  onClose: () => void;
  onSent: (a: Application) => void;
}) {
  const [subject, setSubject] = useState(application.subject ?? "");
  const [body, setBody] = useState(application.body ?? "");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  async function send() {
    setSending(true);
    setError(null);
    const res = await fetch(`/api/applications/${application.id}/send`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ subject, body }),
    });
    const data = await res.json();
    setSending(false);
    if (!res.ok) return setError(data.error);
    onSent(data.application);
  }

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-zinc-900/40 p-4 sm:items-center" onClick={onClose}>
      <div
        className="w-full max-w-2xl rounded-2xl border border-zinc-200 bg-white shadow-xl"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal
      >
        <div className="border-b border-zinc-100 px-6 py-4">
          <p className="text-sm font-semibold text-zinc-900">{application.contact_source === "job_post" ? "Review application" : "Review referral request"}</p>
          <p className="mt-0.5 text-sm text-zinc-500">
            {application.job_title} at {application.company}
          </p>
        </div>
        <div className="space-y-4 px-6 py-5">
          <div className="rounded-lg bg-zinc-50 px-3 py-2.5 text-sm">
            <span className="text-zinc-500">To </span>
            <span className="font-medium text-zinc-900">{application.contact_name || application.contact_email}</span>
            {application.contact_position && <span className="text-zinc-500"> · {application.contact_position}</span>}
            <span className="block text-xs text-zinc-500">{application.contact_email}</span>
          </div>
          <Field label="Subject">
            <Input value={subject} onChange={(e) => setSubject(e.target.value)} />
          </Field>
          <Field label="Message">
            <Textarea rows={12} value={body} onChange={(e) => setBody(e.target.value)} />
          </Field>
          {error && <Alert tone="error">{error}</Alert>}
        </div>
        <div className="flex justify-end gap-2 border-t border-zinc-100 px-6 py-4">
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button onClick={send} disabled={sending || !subject || body.length < 20}>
            {sending && <Spinner />}
            Send from Gmail
          </Button>
        </div>
      </div>
    </div>
  );
}
