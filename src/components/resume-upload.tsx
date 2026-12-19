"use client";

import { useRef, useState } from "react";
import type { ParsedResume } from "@/lib/types";
import { Alert, Spinner, cx } from "./ui";

export function ResumeUpload({
  currentFile,
  onParsed,
}: {
  currentFile?: string | null;
  onParsed: (parsed: ParsedResume, profile: Record<string, unknown>) => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [drag, setDrag] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fileName, setFileName] = useState<string | null>(currentFile ?? null);

  async function upload(file: File) {
    setLoading(true);
    setError(null);
    setFileName(file.name);
    const form = new FormData();
    form.append("resume", file);
    let res: Response;
    let data: { error?: string; parsed?: ParsedResume; profile?: Record<string, unknown> } = {};
    try {
      res = await fetch("/api/resume", { method: "POST", body: form });
      data = await res.json().catch(() => ({}));
    } catch {
      setLoading(false);
      return setError("Couldn't reach the server. Check that it's still running, then try again.");
    }
    setLoading(false);
    if (!res.ok || !data.parsed) return setError(data.error ?? `Upload failed (server error ${res.status}). Check the terminal running the app for details.`);
    onParsed(data.parsed, data.profile ?? {});
  }

  return (
    <div className="space-y-3">
      <button
        type="button"
        onClick={() => input.current?.click()}
        onDragOver={(e) => {
          e.preventDefault();
          setDrag(true);
        }}
        onDragLeave={() => setDrag(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDrag(false);
          const f = e.dataTransfer.files[0];
          if (f) upload(f);
        }}
        disabled={loading}
        className={cx(
          "flex w-full flex-col items-center justify-center rounded-xl border border-dashed px-6 py-10 text-center transition-colors",
          drag ? "border-zinc-900 bg-zinc-50" : "border-zinc-300 bg-white hover:border-zinc-400",
        )}
      >
        {loading ? (
          <>
            <Spinner />
            <p className="mt-3 text-sm font-medium text-zinc-900">Reading your resume…</p>
            <p className="mt-1 text-xs text-zinc-500">This takes about 15 seconds.</p>
          </>
        ) : (
          <>
            <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" className="text-zinc-400">
              <path d="M12 16V4m0 0l-4 4m4-4l4 4M4 16v2a2 2 0 002 2h12a2 2 0 002-2v-2" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
            <p className="mt-3 text-sm font-medium text-zinc-900">
              {fileName ? `${fileName.split("/").pop()} · click to replace` : "Drop your resume here, or click to browse"}
            </p>
            <p className="mt-1 text-xs text-zinc-500">PDF, DOCX or TXT, up to 5 MB</p>
          </>
        )}
      </button>
      <input
        ref={input}
        type="file"
        accept=".pdf,.docx,.txt"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) upload(f);
          e.target.value = "";
        }}
      />
      {error && <Alert tone="error">{error}</Alert>}
    </div>
  );
}
