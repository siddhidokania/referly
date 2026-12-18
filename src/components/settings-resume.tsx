"use client";

import { useRouter } from "next/navigation";
import { ResumeUpload } from "./resume-upload";

export function SettingsResume({ path }: { path: string | null }) {
  const router = useRouter();
  return <ResumeUpload currentFile={path} onParsed={() => router.refresh()} />;
}
