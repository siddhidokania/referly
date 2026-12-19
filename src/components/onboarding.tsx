"use client";

import { useState } from "react";
import type { ParsedResume, Profile } from "@/lib/types";
import { ResumeUpload } from "./resume-upload";
import { ProfileForm, type ProfileValues } from "./profile-form";
import { Badge, Card, cx } from "./ui";

export function Onboarding({ profile }: { profile: Profile }) {
  const [parsed, setParsed] = useState<ParsedResume | null>(profile.parsed);
  const [values, setValues] = useState<ProfileValues>(toValues(profile));
  const step = parsed ? 2 : 1;

  return (
    <div className="mx-auto max-w-2xl">
      <ol className="mb-10 flex items-center gap-3 text-sm">
        {["Resume", "Preferences"].map((label, i) => (
          <li key={label} className="flex items-center gap-3">
            <span
              className={cx(
                "grid h-6 w-6 place-items-center rounded-full text-xs font-medium",
                step > i ? "bg-zinc-900 text-white" : "border border-zinc-300 text-zinc-500",
              )}
            >
              {i + 1}
            </span>
            <span className={step > i ? "font-medium text-zinc-900" : "text-zinc-500"}>{label}</span>
            {i === 0 && <span className="h-px w-10 bg-zinc-200" />}
          </li>
        ))}
      </ol>

      <h1 className="text-2xl font-semibold tracking-tight text-zinc-900">
        {step === 1 ? "Upload your resume" : "Where do you want to work?"}
      </h1>
      <p className="mt-2 text-sm text-zinc-500">
        {step === 1
          ? "You only do this once. We use it to match jobs and write your referral emails."
          : "We pre-filled this from your resume. Check your name, skills, roles and experience, and fix anything that's off."}
      </p>

      <div className="mt-8 space-y-6">
        <ResumeUpload
          currentFile={profile.resume_path}
          onParsed={(p, prof) => {
            setParsed(p);
            setValues((v) => ({
              ...v,
              full_name: (prof.full_name as string) || v.full_name,
              phone: (prof.phone as string) || v.phone,
              current_location: (prof.current_location as string) || v.current_location,
              target_roles: (prof.target_roles as string[]) ?? v.target_roles,
              skills: p.skills,
              experience_years: p.total_experience_years,
            }));
          }}
        />

        {parsed && (
          <>
            <Card className="p-5">
              <p className="text-sm font-medium text-zinc-900">{parsed.headline || parsed.full_name}</p>
              <p className="mt-1 text-sm text-zinc-500">
                {parsed.total_experience_years} years of experience
                {parsed.location ? ` · ${parsed.location}` : ""}
              </p>
              <div className="mt-4 flex flex-wrap gap-1.5">
                {parsed.skills.slice(0, 14).map((s) => (
                  <Badge key={s}>{s}</Badge>
                ))}
              </div>
            </Card>
            <Card className="p-6">
              <ProfileForm
                key={JSON.stringify(values)}
                initial={values}
                submitLabel="Find my jobs"
                onSaved={() => {
                  // A full page load on purpose: the client router could reuse the earlier
                  // "/dashboard -> /onboarding" redirect from before the profile was saved,
                  // and router.push + router.refresh could leave the user on this page.
                  // eslint-disable-next-line @next/next/no-location-assign-relative-destination
                  window.location.assign("/dashboard?refresh=1");
                }}
              />
            </Card>
          </>
        )}
      </div>
    </div>
  );
}

export function toValues(p: Profile): ProfileValues {
  return {
    full_name: p.full_name ?? "",
    phone: p.phone ?? "",
    target_roles: p.target_roles ?? [],
    preferred_locations: p.preferred_locations ?? [],
    current_location: p.current_location ?? "",
    team_size: (p.team_size as ProfileValues["team_size"]) ?? "any",
    remote_ok: p.remote_ok ?? true,
    skills: p.parsed?.skills ?? [],
    experience_years: p.experience_years ?? p.parsed?.total_experience_years ?? null,
    linkedin_url: p.linkedin_url ?? "",
    portfolio_url: p.portfolio_url ?? "",
    resume_url: p.resume_url ?? "",
  };
}
