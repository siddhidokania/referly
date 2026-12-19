import { NextResponse } from "next/server";
import { extractText, getDocumentProxy } from "unpdf";
import mammoth from "mammoth";
import { getUser } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { aiEnabled, parseResume } from "@/lib/ai";
import { errorMessage } from "@/lib/errors";
import { getProfile, saveProfile } from "@/lib/profile";

export const maxDuration = 60;

const MAX_BYTES = 5 * 1024 * 1024;

async function toText(file: File): Promise<string> {
  const buf = new Uint8Array(await file.arrayBuffer());
  const name = file.name.toLowerCase();
  if (name.endsWith(".pdf") || file.type === "application/pdf") {
    const pdf = await getDocumentProxy(buf);
    const { text } = await extractText(pdf, { mergePages: true });
    return text;
  }
  if (name.endsWith(".docx")) {
    const { value } = await mammoth.extractRawText({ buffer: Buffer.from(buf) });
    return value;
  }
  if (name.endsWith(".txt")) return new TextDecoder().decode(buf);
  throw new Error("Upload a PDF, DOCX or TXT file.");
}

export async function POST(req: Request) {
  const { user } = await getUser();
  if (!user) return NextResponse.json({ error: "Not signed in" }, { status: 401 });

  const form = await req.formData();
  const file = form.get("resume");
  if (!(file instanceof File)) return NextResponse.json({ error: "No file uploaded" }, { status: 400 });
  if (file.size > MAX_BYTES) return NextResponse.json({ error: "File is larger than 5 MB" }, { status: 400 });

  try {
    let text: string;
    try {
      text = (await toText(file)).trim();
    } catch (e) {
      console.error("Reading the resume file failed", e);
      return NextResponse.json(
        { error: `We couldn't read this file (${errorMessage(e, "unknown error")}). Try saving it again as a PDF or DOCX.` },
        { status: 400 },
      );
    }
    if (text.length < 200) {
      return NextResponse.json(
        { error: "We couldn't read text from this file. If it's a scanned PDF, export it as text-based PDF." },
        { status: 400 },
      );
    }

    const ext = file.name.split(".").pop()?.toLowerCase() ?? "pdf";
    const path = `${user.id}/resume.${ext}`;
    const admin = createAdminClient();
    const { error: storageError } = await admin.storage.from("resumes").upload(path, file, { upsert: true, contentType: file.type || undefined });
    if (storageError) throw storageError;

    const parsed = await parseResume(text);

    const current = await getProfile(user.id);
    const linkedin = text.match(/(?:https?:\/\/)?(?:[a-z]{2,3}\.)?linkedin\.com\/in\/[A-Za-z0-9_%-]+/i)?.[0];
    const github = text.match(/(?:https?:\/\/)?github\.com\/[A-Za-z0-9_-]+/i)?.[0];
    const https = (u?: string) => (u ? (u.startsWith("http") ? u : `https://${u}`) : null);
    const update = {
      email: current?.email ?? user.email,
      resume_path: path,
      resume_text: text,
      // Keep the experience level the user picked; a new resume shouldn't reset it.
      parsed: current?.parsed?.experience_level ? { ...parsed, experience_level: current.parsed.experience_level } : parsed,
      full_name: current?.full_name || parsed.full_name,
      phone: current?.phone || parsed.phone,
      current_location: current?.current_location || parsed.location || null,
      experience_years: parsed.total_experience_years,
      linkedin_url: current?.linkedin_url || https(linkedin),
      portfolio_url: current?.portfolio_url || https(github),
      target_roles: current?.target_roles?.length ? current.target_roles : parsed.suggested_roles.slice(0, 3),
      updated_at: new Date().toISOString(),
    };
    await saveProfile(user.id, update, user.email);

    return NextResponse.json({ parsed, profile: { id: user.id, ...update }, ai: aiEnabled() });
  } catch (e) {
    console.error(e);
    return NextResponse.json({ error: errorMessage(e, "Upload failed") }, { status: 500 });
  }
}
