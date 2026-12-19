"use client";

import { useState } from "react";
import type { Application } from "@/lib/types";
import { Button, Card } from "./ui";

/** Applications where we did everything we could and the user has to press the final button. */
export function ActionsPanel({ items, onDone }: { items: Application[]; onDone: (id: string) => void }) {
  const [busy, setBusy] = useState<string | null>(null);
  if (!items.length) return null;

  async function done(id: string) {
    setBusy(id);
    await fetch(`/api/applications/${id}/done`, { method: "POST" }).catch(() => {});
    setBusy(null);
    onDone(id);
  }

  return (
    <Card className="mb-6 overflow-hidden">
      <div className="flex items-center gap-2 border-b border-zinc-100 bg-zinc-50 px-5 py-3">
        <span className="grid h-5 min-w-5 place-items-center rounded-full bg-zinc-900 px-1.5 text-xs font-semibold text-white">{items.length}</span>
        <p className="text-sm font-medium text-zinc-900">Needs your click to finish applying</p>
      </div>
      <div className="divide-y divide-zinc-100">
        {items.map((a) => (
          <div key={a.id} className="flex flex-col gap-3 px-5 py-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="min-w-0">
              <p className="truncate text-sm font-medium text-zinc-900">
                {a.job_title} <span className="font-normal text-zinc-500">at {a.company}</span>
              </p>
              {a.form_note && <p className="mt-0.5 text-sm text-zinc-500">{a.form_note}</p>}
            </div>
            <div className="flex shrink-0 gap-2">
              {a.form_url && (
                <a
                  href={a.form_url}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex h-9 items-center rounded-lg bg-zinc-900 px-3 text-sm font-medium text-white hover:bg-zinc-800"
                >
                  Open
                </a>
              )}
              <Button variant="secondary" className="h-9" onClick={() => done(a.id)} disabled={busy === a.id}>
                Done
              </Button>
            </div>
          </div>
        ))}
      </div>
    </Card>
  );
}
