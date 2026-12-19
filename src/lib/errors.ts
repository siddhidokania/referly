/**
 * A message a person can act on, from anything that was thrown: Error, Supabase
 * error objects ({ message, code, details, hint }), or strings.
 */
export function errorMessage(e: unknown, fallback = "Something went wrong"): string {
  if (!e) return fallback;
  if (typeof e === "string") return e;
  const o = e as { message?: unknown; code?: unknown; details?: unknown; hint?: unknown; error?: unknown };
  const code = typeof o.code === "string" ? o.code : "";
  const msg = typeof o.message === "string" && o.message ? o.message : typeof o.error === "string" ? o.error : "";

  if (code === "42501" || /permission denied for (table|schema)/i.test(msg)) {
    return `Database permission error (${msg || code}). In Supabase, open SQL Editor and run supabase/update-5-grants.sql, then try again.`;
  }
  if (code === "PGRST204" || code === "42703" || /column .* (does not exist|schema cache)/i.test(msg)) {
    return `Your database is missing a column (${msg}). Run the update files in the supabase folder (update-2 to update-5) in the Supabase SQL Editor, then try again.`;
  }
  if (code === "42P01" || /relation .* does not exist/i.test(msg)) {
    return `Your database is missing a table (${msg}). Run supabase/schema.sql in the Supabase SQL Editor.`;
  }
  if (/bucket not found/i.test(msg)) {
    return "The 'resumes' storage bucket is missing. Run supabase/schema.sql in the Supabase SQL Editor (it creates the bucket).";
  }
  if (/invalid api key|jwt|supabaseKey is required/i.test(msg)) {
    return `Supabase keys look wrong (${msg}). Check NEXT_PUBLIC_SUPABASE_URL, NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY and SUPABASE_SECRET_KEY in .env.local, then restart.`;
  }
  if (msg) return [msg, typeof o.hint === "string" && o.hint ? o.hint : ""].filter(Boolean).join(" ");
  return fallback;
}
