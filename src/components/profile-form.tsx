"use client";

import { useState } from "react";
import { Alert, Button, Field, Input, Select, Spinner } from "./ui";

export type ProfileValues = {
  full_name: string;
  phone: string;
  target_roles: string[];
  preferred_locations: string[];
  current_location: string;
  team_size: "any" | "startup" | "small" | "mid" | "large";
  remote_ok: boolean;
  skills: string[];
  experience_years: number | null;
  linkedin_url: string;
  portfolio_url: string;
  resume_url: string;
};

const split = (s: string) => s.split(",").map((x) => x.trim()).filter(Boolean);

export function ProfileForm({
  initial,
  submitLabel = "Save",
  onSaved,
}: {
  initial: ProfileValues;
  submitLabel?: string;
  onSaved?: () => void;
}) {
  const [v, setV] = useState({
    ...initial,
    roles: initial.target_roles.join(", "),
    locations: initial.preferred_locations.join(", "),
    skillText: initial.skills.join(", "),
    years: initial.experience_years == null ? "" : String(initial.experience_years),
  });
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState<{ tone: "neutral" | "error"; text: string } | null>(null);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setMsg(null);
    let res: Response;
    try {
      res = await fetch("/api/profile", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        full_name: v.full_name,
        phone: v.phone,
        target_roles: split(v.roles),
        preferred_locations: split(v.locations),
        current_location: v.current_location,
        team_size: v.team_size,
        remote_ok: v.remote_ok,
        skills: split(v.skillText),
        experience_years: v.years.trim() === "" ? null : Number(v.years),
        linkedin_url: v.linkedin_url.trim(),
        portfolio_url: v.portfolio_url.trim(),
        resume_url: v.resume_url.trim(),
      }),
      });
    } catch {
      setSaving(false);
      return setMsg({ tone: "error", text: "Couldn't reach the server. Check that it's still running, then try again." });
    }
    const data = (await res.json().catch(() => ({}))) as { error?: string };
    setSaving(false);
    if (!res.ok) return setMsg({ tone: "error", text: data.error ?? `Couldn't save (server error ${res.status}).` });
    setMsg({ tone: "neutral", text: onSaved ? "Saved. Finding your jobs…" : "Saved." });
    onSaved?.();
  }

  return (
    <form onSubmit={save} className="space-y-5">
      <div className="grid gap-5 sm:grid-cols-2">
        <Field label="Full name">
          <Input value={v.full_name} onChange={(e) => setV({ ...v, full_name: e.target.value })} required />
        </Field>
        <Field label="Phone" hint="Optional. Added to your email signature.">
          <Input value={v.phone} onChange={(e) => setV({ ...v, phone: e.target.value })} />
        </Field>
      </div>
      <Field label="Roles you want" hint="Comma separated, up to 3 work best. e.g. Frontend Engineer, React Developer">
        <Input value={v.roles} onChange={(e) => setV({ ...v, roles: e.target.value })} required />
      </Field>
      <div className="grid gap-5 sm:grid-cols-[1fr_10rem]">
        <Field label="Your skills" hint="Comma separated. Used to match jobs and in your emails.">
          <Input value={v.skillText} onChange={(e) => setV({ ...v, skillText: e.target.value })} />
        </Field>
        <Field label="Years of experience">
          <Input
            type="number"
            min={0}
            max={60}
            step={0.5}
            value={v.years}
            onChange={(e) => setV({ ...v, years: e.target.value })}
          />
        </Field>
      </div>
      <div className="grid gap-5 sm:grid-cols-2">
        <Field label="Preferred locations" hint="Comma separated. e.g. Bengaluru, Pune">
          <Input value={v.locations} onChange={(e) => setV({ ...v, locations: e.target.value })} />
        </Field>
        <Field label="Current location">
          <Input value={v.current_location} onChange={(e) => setV({ ...v, current_location: e.target.value })} required />
        </Field>
      </div>
      <div className="grid gap-5 sm:grid-cols-2">
        <Field label="Preferred team size">
          <Select value={v.team_size} onChange={(e) => setV({ ...v, team_size: e.target.value as ProfileValues["team_size"] })}>
            <option value="any">No preference</option>
            <option value="startup">Early-stage startup (1–50)</option>
            <option value="small">Small company (50–200)</option>
            <option value="mid">Mid-size (200–1,000)</option>
            <option value="large">Large company (1,000+)</option>
          </Select>
        </Field>
        <Field label="Remote work">
          <Select value={v.remote_ok ? "yes" : "no"} onChange={(e) => setV({ ...v, remote_ok: e.target.value === "yes" })}>
            <option value="yes">Include remote jobs</option>
            <option value="no">On-site or hybrid only</option>
          </Select>
        </Field>
      </div>
      <div className="grid gap-5 sm:grid-cols-3">
        <Field label="LinkedIn profile" hint="Optional. Used to fill application forms.">
          <Input type="url" placeholder="https://linkedin.com/in/…" value={v.linkedin_url} onChange={(e) => setV({ ...v, linkedin_url: e.target.value })} />
        </Field>
        <Field label="GitHub or portfolio" hint="Optional.">
          <Input type="url" placeholder="https://…" value={v.portfolio_url} onChange={(e) => setV({ ...v, portfolio_url: e.target.value })} />
        </Field>
        <Field label="Public resume link" hint="Optional, e.g. a Google Drive link set to 'Anyone with the link'. For forms that ask for one.">
          <Input type="url" placeholder="https://drive.google.com/…" value={v.resume_url} onChange={(e) => setV({ ...v, resume_url: e.target.value })} />
        </Field>
      </div>
      {msg && <Alert tone={msg.tone}>{msg.text}</Alert>}
      <Button type="submit" disabled={saving}>
        {saving && <Spinner />}
        {submitLabel}
      </Button>
    </form>
  );
}
