import { getUser } from "@/lib/supabase/server";
import { ButtonLink, Card, PageHeader, cx } from "@/components/ui";
import { timeAgo } from "@/lib/format";
import type { Application } from "@/lib/types";

export const metadata = { title: "Applications" };

const STATUS: Record<string, string> = {
  sent: "bg-zinc-900 text-white",
  draft: "border border-zinc-200 text-zinc-600",
  failed: "border border-red-200 bg-red-50 text-red-700",
};

export default async function ApplicationsPage() {
  const { supabase } = await getUser();
  const { data } = await supabase.from("applications").select("*").order("created_at", { ascending: false }).limit(500);
  const apps = (data ?? []) as Application[];
  const sent = apps.filter((a) => a.status === "sent").length;

  return (
    <div>
      <PageHeader title="Applications" description={`${sent} email${sent === 1 ? "" : "s"} sent.`} />
      {apps.length === 0 ? (
        <Card className="px-6 py-16 text-center">
          <p className="text-sm font-medium text-zinc-900">No applications yet</p>
          <p className="mt-1 text-sm text-zinc-500">Click Apply on a job and it shows up here.</p>
          <ButtonLink href="/dashboard" className="mt-6">
            Browse jobs
          </ButtonLink>
        </Card>
      ) : (
        <Card className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-zinc-100 text-xs uppercase tracking-wide text-zinc-400">
              <tr>
                <th className="px-5 py-3 font-medium">Role</th>
                <th className="px-5 py-3 font-medium">Contacted</th>
                <th className="px-5 py-3 font-medium">Status</th>
                <th className="px-5 py-3 font-medium">When</th>
                <th className="px-5 py-3" />
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-100">
              {apps.map((a) => (
                <tr key={a.id} className="align-top">
                  <td className="px-5 py-4">
                    <p className="font-medium text-zinc-900">{a.job_title}</p>
                    <p className="text-zinc-500">{a.company}</p>
                  </td>
                  <td className="px-5 py-4">
                    <p className="text-zinc-900">{a.contact_name || "—"}</p>
                    <p className="text-zinc-500">{a.contact_position || a.contact_email}</p>
                    {a.email_guessed && <p className="text-xs text-zinc-400">Email guessed from company format</p>}
                    {a.contact_source === "web_search" && a.email_guessed === false && <p className="text-xs text-zinc-400">Email checked before sending</p>}
                  </td>
                  <td className="px-5 py-4">
                    <span className={cx("inline-flex rounded-md px-2 py-0.5 text-xs font-medium capitalize", STATUS[a.status])}>
                      {a.status}
                    </span>
                    {a.error && <p className="mt-1 max-w-48 text-xs text-red-600">{a.error}</p>}
                    {a.form_status === "submitted" && <p className="mt-1 text-xs text-zinc-500">Form submitted</p>}
                    {a.form_status === "needs_click" && a.form_url && (
                      <a href={a.form_url} target="_blank" rel="noreferrer" className="mt-1 block text-xs text-zinc-900 underline underline-offset-2">
                        {a.action_done ? "Form: done by you" : "Form needs your click"}
                      </a>
                    )}
                  </td>
                  <td className="whitespace-nowrap px-5 py-4 text-zinc-500">{timeAgo(a.sent_at ?? a.created_at)}</td>
                  <td className="px-5 py-4 text-right">
                    {a.body && (
                      <details className="group inline-block text-left">
                        <summary className="cursor-pointer list-none text-zinc-500 hover:text-zinc-900">View email</summary>
                        <div className="absolute right-6 z-10 mt-2 w-[min(32rem,85vw)] rounded-xl border border-zinc-200 bg-white p-4 text-sm shadow-lg">
                          <p className="font-medium text-zinc-900">{a.subject}</p>
                          <p className="mt-3 whitespace-pre-line leading-6 text-zinc-600">{a.body}</p>
                        </div>
                      </details>
                    )}
                    {a.apply_url && (
                      <a href={a.apply_url} target="_blank" rel="noreferrer" className="ml-4 text-zinc-500 hover:text-zinc-900">
                        Job ↗
                      </a>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      )}
    </div>
  );
}
