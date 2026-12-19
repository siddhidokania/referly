import { getUser } from "@/lib/supabase/server";
import { getProfile } from "@/lib/profile";
import { Onboarding } from "@/components/onboarding";
import type { Profile } from "@/lib/types";

export const metadata = { title: "Set up your profile" };

export default async function OnboardingPage() {
  const { user } = await getUser();
  const profile = await getProfile(user!.id);
  return <Onboarding profile={profile ?? ({ id: user!.id, target_roles: [], preferred_locations: [] } as unknown as Profile)} />;
}
