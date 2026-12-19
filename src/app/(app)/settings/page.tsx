import { getUser } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { getUsage, FREE_APPLICATIONS, DAILY_SEND_LIMIT } from "@/lib/billing";
import { Alert, Card, PageHeader } from "@/components/ui";
import { ProfileForm } from "@/components/profile-form";
import { toValues } from "@/lib/profile-values";
import { AlertsToggle, GmailControls, UpgradeButton } from "@/components/settings-client";
import { SettingsResume } from "@/components/settings-resume";
import { getProfile } from "@/lib/profile";

export const metadata = { title: "Settings" };

function Section({ id, title, description, children }: { id: string; title: string; description: string; children: React.ReactNode }) {
  return (
    <section id={id} className="grid scroll-mt-24 gap-6 border-b border-zinc-200 py-10 first:pt-0 last:border-0 md:grid-cols-3">
      <div>
        <h2 className="text-sm font-semibold text-zinc-900">{title}</h2>
        <p className="mt-1 text-sm text-zinc-500">{description}</p>
      </div>
      <div className="md:col-span-2">{children}</div>
    </section>
  );
}

export default async function SettingsPage({ searchParams }: PageProps<"/settings">) {
  const { gmail: gmailStatus } = await searchParams;
  const { supabase, user } = await getUser();
  const [{ data: profile }, { data: gmail }, usage] = await Promise.all([
    getProfile(user!.id).then((data) => ({ data })),
    createAdminClient().from("gmail_tokens").select("email").eq("user_id", user!.id).maybeSingle(),
    getUsage(supabase, user!.id),
  ]);

  return (
    <div>
      <PageHeader title="Settings" description="Your profile, email connection and plan." />

      <Section id="profile" title="Job preferences" description="Used to search and rank jobs.">
        <Card className="p-6">{profile && <ProfileForm initial={toValues(profile)} />}</Card>
      </Section>

      <Section id="resume" title="Resume" description="Upload a new version anytime. We'll re-read it.">
        <SettingsResume path={profile?.resume_path ?? null} />
      </Section>

      <Section id="gmail" title="Gmail" description="Applications and referral emails are sent from your own Gmail. We can only send, never read your inbox.">
        <Card className="flex flex-col gap-4 p-6 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <p className="text-sm font-medium text-zinc-900">{gmail ? "Connected" : "Not connected"}</p>
            <p className="text-sm text-zinc-500">{gmail ? gmail.email ?? "Gmail account" : "Connect to start sending referral requests."}</p>
          </div>
          <GmailControls email={gmail ? gmail.email ?? "" : null} />
        </Card>
        {gmailStatus === "setup" && (
          <div className="mt-3">
            <Alert tone="error">
              Gmail sending isn&apos;t set up yet. Add GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET and NEXT_PUBLIC_APP_URL to .env.local
              (see README step 6), restart the app, and try again.
            </Alert>
          </div>
        )}
        {gmailStatus === "error" && (
          <div className="mt-3">
            <Alert tone="error">Gmail connection didn&apos;t go through. Try again and allow the send permission.</Alert>
          </div>
        )}
      </Section>

      <Section id="alerts" title="Job alerts" description="We check for new jobs a few times a day and email you the best new matches.">
        <Card className="p-6">
          <AlertsToggle initial={profile?.alerts_enabled !== false} canEmail={Boolean(gmail)} />
        </Card>
      </Section>

      <Section id="billing" title="Plan" description={`Free accounts get ${FREE_APPLICATIONS} applications. Pro is ₹199 every 2 weeks.`}>
        <Card className="p-6">
          <div className="flex items-baseline justify-between">
            <p className="text-sm font-medium text-zinc-900">{usage.subscribed ? "Pro" : "Free"}</p>
            <p className="text-sm text-zinc-500">
              {usage.sent} sent · {usage.sentToday}/{DAILY_SEND_LIMIT} today
            </p>
          </div>
          {usage.subscribed ? (
            <p className="mt-2 text-sm text-zinc-500">
              Renews {usage.currentEnd ? new Date(usage.currentEnd).toLocaleDateString("en-IN", { day: "numeric", month: "long" }) : "every 2 weeks"}.
            </p>
          ) : (
            <>
              <div className="mt-4 h-1.5 overflow-hidden rounded-full bg-zinc-100">
                <div className="h-full bg-zinc-900" style={{ width: `${Math.min(100, (usage.sent / FREE_APPLICATIONS) * 100)}%` }} />
              </div>
              <p className="mb-6 mt-2 text-sm text-zinc-500">{usage.freeLeft} of {FREE_APPLICATIONS} free applications left.</p>
              <UpgradeButton />
            </>
          )}
        </Card>
      </Section>
    </div>
  );
}
