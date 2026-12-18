import { getUser } from "@/lib/supabase/server";
import { Onboarding } from "@/components/onboarding";
import type { Profile } from "@/lib/types";

export const metadata = { title: "Set up your profile" };

export default async function OnboardingPage() {
  const { supabase, user } = await getUser();
  const { data: profile } = await supabase.from("profiles").select("*").eq("id", user!.id).single<Profile>();
  return <Onboarding profile={profile ?? ({ id: user!.id, target_roles: [], preferred_locations: [] } as unknown as Profile)} />;
}
