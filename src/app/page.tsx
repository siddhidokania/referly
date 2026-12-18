import { ButtonLink, Logo } from "@/components/ui";
import { APP_NAME } from "@/lib/config";
import { getUser } from "@/lib/supabase/server";

const steps = [
  {
    n: "01",
    title: "Upload your resume once",
    body: "We read it and build your profile: skills, experience and the roles you should target. Add where you want to work and the team size you prefer.",
  },
  {
    n: "02",
    title: "Get matched to fresh openings",
    body: "Every search pulls recent jobs from Google Jobs, job boards and public LinkedIn hiring posts near your preferred locations, ranked by how well they fit you.",
  },
  {
    n: "03",
    title: "Click apply. We ask for the referral.",
    body: "We find the right person at the company, write a short, personal referral request from your profile, and send it from your own Gmail.",
  },
];

const faqs = [
  {
    q: "Where do the jobs come from?",
    a: "Google Jobs (which includes listings from LinkedIn, Naukri, Indeed and company career pages), the JSearch job API, and public LinkedIn posts where people announce they're hiring.",
  },
  {
    q: "Who do the emails go to?",
    a: "A recruiter, or someone in the same function as the role, at the hiring company. We only send to addresses that pass verification.",
  },
  {
    q: "Is it sent from my account?",
    a: "Yes. Emails go from your Gmail, so replies come straight to you. We can only send mail, never read your inbox, and you can disconnect anytime.",
  },
  {
    q: "Can I check an email before it's sent?",
    a: "Yes. Turn on “Review before sending” and every email opens for you to edit first.",
  },
];

export default async function Home() {
  const { user } = await getUser();
  return (
    <div className="flex min-h-screen flex-col bg-white">
      <header className="sticky top-0 z-10 border-b border-zinc-100 bg-white/80 backdrop-blur">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between px-6">
          <Logo />
          <nav className="flex items-center gap-1">
            <a href="#how" className="hidden px-3 text-sm text-zinc-600 hover:text-zinc-900 sm:block">
              How it works
            </a>
            <a href="#pricing" className="hidden px-3 text-sm text-zinc-600 hover:text-zinc-900 sm:block">
              Pricing
            </a>
            {user ? (
              <ButtonLink href="/dashboard">Open dashboard</ButtonLink>
            ) : (
              <>
                <ButtonLink href="/login" variant="ghost">
                  Log in
                </ButtonLink>
                <ButtonLink href="/signup">Get started</ButtonLink>
              </>
            )}
          </nav>
        </div>
      </header>

      <main className="flex-1">
        <section className="mx-auto max-w-6xl px-6 pb-24 pt-24 sm:pt-32">
          <div className="max-w-3xl">
            <p className="mb-6 inline-flex items-center gap-2 rounded-full border border-zinc-200 px-3 py-1 text-xs font-medium text-zinc-600">
              <span className="h-1.5 w-1.5 rounded-full bg-zinc-900" />
              10 free applications. No card needed.
            </p>
            <h1 className="text-4xl font-semibold leading-[1.1] tracking-tight text-zinc-900 sm:text-6xl">
              Find the job. Get the referral.
              <span className="text-zinc-400"> In one click.</span>
            </h1>
            <p className="mt-6 max-w-2xl text-lg leading-8 text-zinc-600">
              {APP_NAME} finds fresh openings that match your resume and location, then writes and sends a personal
              referral request to someone at the company, from your own email.
            </p>
            <div className="mt-10 flex flex-wrap gap-3">
              <ButtonLink href={user ? "/dashboard" : "/signup"} className="h-11 px-6">
                Start applying free
              </ButtonLink>
              <ButtonLink href="#how" variant="secondary" className="h-11 px-6">
                See how it works
              </ButtonLink>
            </div>
          </div>

          <div className="mt-20 overflow-hidden rounded-2xl border border-zinc-200 bg-zinc-50 p-2 shadow-sm">
            <div className="rounded-xl border border-zinc-200 bg-white">
              {[
                ["Senior Frontend Engineer", "Razorpay", "Bengaluru", 92],
                ["Product Engineer", "Zerodha", "Bengaluru · Hybrid", 88],
                ["Full Stack Developer", "Postman", "Remote", 81],
              ].map(([title, co, loc, score], i) => (
                <div
                  key={i}
                  className="flex items-center justify-between gap-4 border-b border-zinc-100 px-5 py-4 last:border-0"
                >
                  <div className="flex items-center gap-4">
                    <div className="grid h-10 w-10 place-items-center rounded-lg border border-zinc-200 bg-zinc-50 text-sm font-semibold text-zinc-700">
                      {String(co)[0]}
                    </div>
                    <div>
                      <p className="text-sm font-medium text-zinc-900">{title}</p>
                      <p className="text-sm text-zinc-500">
                        {co} · {loc}
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-4">
                    <span className="hidden text-sm tabular-nums text-zinc-500 sm:block">{score}% match</span>
                    <span
                      className={`rounded-lg px-3 py-1.5 text-xs font-medium ${
                        i === 0 ? "bg-zinc-100 text-zinc-600" : "bg-zinc-900 text-white"
                      }`}
                    >
                      {i === 0 ? "Referral sent" : "Apply"}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </section>

        <section id="how" className="border-t border-zinc-100 bg-zinc-50/60">
          <div className="mx-auto max-w-6xl px-6 py-24">
            <h2 className="text-3xl font-semibold tracking-tight text-zinc-900">How it works</h2>
            <p className="mt-3 max-w-xl text-zinc-600">Set it up in five minutes. After that, applying takes one click.</p>
            <div className="mt-12 grid gap-6 md:grid-cols-3">
              {steps.map((s) => (
                <div key={s.n} className="rounded-xl border border-zinc-200 bg-white p-6">
                  <p className="font-mono text-xs text-zinc-400">{s.n}</p>
                  <h3 className="mt-4 font-semibold text-zinc-900">{s.title}</h3>
                  <p className="mt-2 text-sm leading-6 text-zinc-600">{s.body}</p>
                </div>
              ))}
            </div>
          </div>
        </section>

        <section id="pricing" className="border-t border-zinc-100">
          <div className="mx-auto max-w-6xl px-6 py-24">
            <h2 className="text-3xl font-semibold tracking-tight text-zinc-900">Simple pricing</h2>
            <p className="mt-3 text-zinc-600">Try it free. Upgrade when it works for you.</p>
            <div className="mt-12 grid max-w-3xl gap-6 md:grid-cols-2">
              <div className="rounded-xl border border-zinc-200 p-6">
                <p className="text-sm font-medium text-zinc-600">Free</p>
                <p className="mt-3 text-4xl font-semibold tracking-tight">₹0</p>
                <ul className="mt-6 space-y-2 text-sm text-zinc-600">
                  <li>10 referral applications</li>
                  <li>Resume parsing and job matching</li>
                  <li>Sent from your Gmail</li>
                </ul>
                <ButtonLink href="/signup" variant="secondary" className="mt-8 w-full">
                  Start free
                </ButtonLink>
              </div>
              <div className="rounded-xl border border-zinc-900 p-6 ring-1 ring-zinc-900">
                <p className="text-sm font-medium text-zinc-600">Pro</p>
                <p className="mt-3 text-4xl font-semibold tracking-tight">
                  ₹199<span className="text-base font-normal text-zinc-500"> / 2 weeks</span>
                </p>
                <ul className="mt-6 space-y-2 text-sm text-zinc-600">
                  <li>Unlimited applications (up to 25 a day)</li>
                  <li>Fresh job search anytime</li>
                  <li>Cancel anytime</li>
                </ul>
                <ButtonLink href="/signup" className="mt-8 w-full">
                  Get Pro
                </ButtonLink>
              </div>
            </div>
          </div>
        </section>

        <section className="border-t border-zinc-100 bg-zinc-50/60">
          <div className="mx-auto max-w-6xl px-6 py-24">
            <h2 className="text-3xl font-semibold tracking-tight text-zinc-900">Questions</h2>
            <dl className="mt-10 grid gap-x-12 gap-y-8 md:grid-cols-2">
              {faqs.map((f) => (
                <div key={f.q}>
                  <dt className="font-medium text-zinc-900">{f.q}</dt>
                  <dd className="mt-2 text-sm leading-6 text-zinc-600">{f.a}</dd>
                </div>
              ))}
            </dl>
          </div>
        </section>
      </main>

      <footer className="border-t border-zinc-100">
        <div className="mx-auto flex max-w-6xl flex-col gap-2 px-6 py-8 text-sm text-zinc-500 sm:flex-row sm:justify-between">
          <span>© {new Date().getFullYear()} {APP_NAME}</span>
          <span>Built for job seekers who&apos;d rather be interviewing.</span>
        </div>
      </footer>
    </div>
  );
}
