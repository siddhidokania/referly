import "server-only";
import { createAdminClient } from "./supabase/admin";
import type { Profile } from "./types";

/**
 * Profile reads and writes go through the server key, always filtered to the signed-in
 * user's id. This way a missing grant or row-level-security setting in Supabase can't
 * silently drop a save (an update blocked by RLS changes 0 rows and returns no error),
 * which used to send users back to onboarding in a loop.
 */
export async function getProfile(userId: string): Promise<Profile | null> {
  const { data, error } = await createAdminClient().from("profiles").select("*").eq("id", userId).maybeSingle<Profile>();
  if (error) throw error;
  return data;
}

/** Updates the user's profile row, creating it if the signup trigger didn't. Throws if nothing was saved. */
export async function saveProfile(userId: string, patch: Record<string, unknown>, email?: string | null): Promise<Profile> {
  const admin = createAdminClient();
  const { data, error } = await admin.from("profiles").update(patch).eq("id", userId).select("*").maybeSingle<Profile>();
  if (error) throw error;
  if (data) return data;
  const { data: inserted, error: insertError } = await admin
    .from("profiles")
    .insert({ id: userId, email: email ?? null, ...patch })
    .select("*")
    .single<Profile>();
  if (insertError) throw insertError;
  return inserted;
}
