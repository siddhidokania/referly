import Link from "next/link";
import { redirect } from "next/navigation";
import { Logo } from "@/components/ui";
import { NavLinks } from "@/components/nav-links";
import { getUser } from "@/lib/supabase/server";
import { getUsage } from "@/lib/billing";

export default async function AppLayout({ children }: LayoutProps<"/">) {
  const { supabase, user } = await getUser();
  if (!user) redirect("/login");
  const usage = await getUsage(supabase, user.id);

  return (
    <div className="flex min-h-screen flex-col">
      <header className="sticky top-0 z-20 border-b border-zinc-200 bg-white/90 backdrop-blur">
        <div className="mx-auto flex h-14 max-w-6xl items-center justify-between gap-4 px-6">
          <div className="flex items-center gap-6">
            <Logo href="/dashboard" />
            <div className="hidden sm:block">
              <NavLinks />
            </div>
          </div>
          <div className="flex items-center gap-3">
            <Link
              href="/settings#billing"
              className="rounded-md border border-zinc-200 px-2.5 py-1 text-xs font-medium text-zinc-600 hover:border-zinc-300"
            >
              {usage.subscribed ? "Pro" : `${usage.freeLeft} free left`}
            </Link>
            <form action="/auth/signout" method="post">
              <button className="text-sm text-zinc-500 hover:text-zinc-900">Sign out</button>
            </form>
          </div>
        </div>
        <div className="border-t border-zinc-100 px-4 py-2 sm:hidden">
          <NavLinks />
        </div>
      </header>
      <main className="mx-auto w-full max-w-6xl flex-1 px-6 py-10">{children}</main>
    </div>
  );
}
