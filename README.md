# Referly

Upload your resume once. Referly shows matching jobs as cards. Swipe right or tap **Apply** and it does the rest: finds a person at the company who could refer you, writes a referral email for that job and your resume, sends it from your Gmail with your resume attached, and fills the job's Google Form. When an application needs your final click (LinkedIn, Naukri, a company careers page, or a form question only you can answer), it tells you and gives you the link.

**Stack:** Next.js 16 (App Router) · Supabase (auth, Postgres, storage) · Google Gemini (free) or Claude (optional) · SerpAPI (Google Jobs, LinkedIn hiring posts, finding referrers) · JSearch · Hunter.io (optional) · Gmail API · Razorpay subscriptions.

## What's in it

| Feature | Where |
|---|---|
| Email/password and Google login | `src/components/auth-form.tsx`, `src/proxy.ts` |
| Resume upload, parsed by Claude into a profile | `src/app/api/resume`, `src/lib/ai.ts` |
| Preferences: roles, locations, current location, team size, remote | `src/components/profile-form.tsx` |
| Job discovery: Google Jobs, JSearch, public LinkedIn and X hiring posts | `src/lib/jobs/` |
| Apply by email: when a post says "send your resume to ...", Apply emails the application and resume to that address | `src/lib/jobs/posts.ts`, `src/lib/jobs/emails.ts`, `src/app/api/apply/route.ts` |
| Ranking against the profile (title, skills, location, recency, team size) | `src/lib/jobs/rank.ts` |
| Swipeable job cards (swipe right / tap Apply / → key; swipe left to skip) | `src/components/swipe-deck.tsx` |
| One-click apply pipeline | `src/app/api/apply/route.ts` |
| Free referrer finder: current employees on the team via Google search + email format, checked before sending when a key is set | `src/lib/referrer.ts`, `src/lib/verify-email.ts` (Hunter used first if configured: `src/lib/contacts.ts`) |
| Referral email written for the job description and resume, sent from Gmail with resume attached | `src/lib/ai.ts`, `src/lib/gmail.ts`, `src/lib/apply.ts` |
| Google Form auto-fill and submit; prefilled link when the user must finish | `src/lib/forms.ts` |
| "Needs your click" list and browser notifications | `src/components/actions-panel.tsx` |
| AI provider switch (Gemini free / Claude / none) | `src/lib/llm.ts` |
| Optional "Review emails before sending" with editable draft | `src/components/review-dialog.tsx` |
| 10 free applications, then ₹199 / 2 weeks, 25 emails/day cap | `src/lib/billing.ts`, `src/app/api/billing/` |

LinkedIn and Naukri are never scraped directly. Their listings arrive through Google Jobs and JSearch, and LinkedIn and X hiring posts are found through Google search results. For LinkedIn posts, the app also reads the public post page (no login) to get the full text, since the email address is often cut off in Google's snippet.

## Setup

### 1. Install

```bash
npm install
cp .env.example .env.local
```

### 2. Supabase

1. Create a project at [supabase.com](https://supabase.com).
2. SQL editor → paste and run `supabase/schema.sql`. (Already set up before? Run each update you haven't run yet, in order: `supabase/update-2-auto-apply.sql`, `supabase/update-3-apply-by-email.sql`, `supabase/update-4-job-alerts.sql`, `supabase/update-5-grants.sql`, `supabase/update-6-job-pool.sql`.)
3. Project settings → API Keys → copy the URL, publishable key and secret key into `.env.local`.
4. Authentication → URL configuration: set Site URL to your app URL and add `http://localhost:3000/auth/callback` (and your production `/auth/callback`) to redirect URLs.
5. Optional: Authentication → Providers → Google, to enable "Continue with Google".

### 3. AI: free Gemini key (recommended)

1. Go to [aistudio.google.com](https://aistudio.google.com) and sign in with a Google account.
2. Click **Get API key** → **Create API key** (it creates a Google Cloud project for you if needed).
3. Copy the key into `GEMINI_API_KEY` in `.env.local` and restart `npm run dev`.

No card is needed. The free tier has per-minute and per-day request limits (see your limits in AI Studio); each Apply uses one or two requests. If Google renames the model, set `GEMINI_MODEL`.

Claude is used instead when `ANTHROPIC_API_KEY` is set (paid). With no AI key the app still works: simple resume parsing, a template email, and keyword-based form filling. If an AI call fails (limit reached, bad key), the app falls back the same way.

### 4. Job sources

- [SerpAPI](https://serpapi.com) → `SERPAPI_KEY` (Google Jobs, LinkedIn post search, and the free referrer finder).
- [RapidAPI JSearch](https://rapidapi.com/letscrape-6bRBa3QguO5/api/jsearch) → `RAPIDAPI_KEY`.

One of the two is enough to start; both give the best coverage.

### 5. Contact finder

Free by default, using `SERPAPI_KEY`. On Apply it:

1. cleans up the company name ("Acme Careers Pvt. Ltd." → "Acme") and finds its email domain (from the job link, or one Google search). A domain must match the company name (ethereallabradors.com is not "Ethereal Labs"), and one found only by search must name the company on its own website,
2. checks the domain accepts email (DNS MX lookup),
3. searches Google for public LinkedIn profiles at the company (`site:linkedin.com/in`) and picks a current employee on the team closest to the role (no LinkedIn login or scraping). The profile must name the company in full ("Ethereal Labs", not just "Ethereal"). Former employees ("ex-Acme") and interns are skipped; recruiters are a fallback,
4. works out the work email from the company's format (found by searching for published addresses at that domain; `first.last@` when unknown),
5. checks the address if an email check key is set (below),
6. also reads the company's own website (home, careers, contact and about pages) and Google results for published addresses. If no person is found, or every guess would bounce, it sends an application to the company's careers/HR inbox (careers@, hr@, jobs@...). General inboxes like contact@, info@, hello@ or support@ are never used.

**Reposted jobs.** Job sites and fresher-job blogs often repost jobs under their own name (Google Jobs may show "Cisco Hiring 2026: Software Engineer" from "codingcircle"). Referly reads the real employer from the title or description ("Cisco Hiring...", "About Infosys:") and contacts that company. An address in a job board's description is only used if it's at the employer's own domain, so a blog's contact@ is never emailed. If the employer can't be worked out, you're asked for a contact.

**Before sending.** Only a confirmed person (email check passed), a careers/HR inbox the employer publishes, or the address a recruiter put in their own post is emailed automatically. A guessed personal address is shown to you first, with the person's LinkedIn, to confirm or correct.

Domain and format are cached per company. Each apply uses 1 to 3 SerpAPI searches.

**Email check (recommended).** Without it the email is a guess, and guesses can bounce. Add one of these keys (all have free credits; the first one set is used):

| Key | Service |
|---|---|
| `BOUNCER_API_KEY` | [usebouncer.com](https://www.usebouncer.com) |
| `EMAILABLE_API_KEY` | [emailable.com](https://emailable.com) |
| `ZEROBOUNCE_API_KEY` | [zerobounce.net](https://www.zerobounce.net) |

With a key, Referly checks the address before sending. If it would bounce, it tries the next email format, then the next person (at most `MAX_EMAIL_CHECKS`, default 4, per apply). A format that checks out is saved for that company, so later applies usually need one check. If every address would bounce, nothing is sent and you're asked for an email instead. Companies that accept every address can't be checked; those are still sent and marked as a guess.

Without a key, a guessed personal address is **never sent automatically**. Referly uses the company's published careers/HR inbox if it has one; otherwise it shows you the person it found, their LinkedIn and the guessed email, so you can check it and press Write email.

Which service: Emailable gives 250 free checks when you sign up, and Bouncer gives 100. ZeroBounce's monthly free plan may need a work email address to sign up. Steps: create an account, copy the API key from the dashboard, add a line like `EMAILABLE_API_KEY=...` to `.env.local`, and restart `npm run dev`.

Optional: [Hunter.io](https://hunter.io) → `HUNTER_API_KEY` for verified emails. It's tried first, and the free finder is the fallback.

### 6. Gmail sending

1. [Google Cloud console](https://console.cloud.google.com) → new project → enable **Gmail API**.
2. OAuth consent screen → External → add scope `gmail.send`. Add yourself as a test user while in testing.
3. Credentials → OAuth client ID → Web application. Authorized redirect URI: `http://localhost:3000/api/gmail/callback` (and the production one).
4. Put the client ID and secret in `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET`.

`gmail.send` is a sensitive scope: before opening to the public, submit the app for Google verification (usually a few days to weeks).

### 7. Razorpay

1. Dashboard → Subscriptions → Plans → create a plan: ₹199, period **weekly**, interval **2**. Copy the plan ID into `RAZORPAY_PLAN_ID`.
2. Settings → API keys → `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, and the same key ID in `NEXT_PUBLIC_RAZORPAY_KEY_ID`.
3. Settings → Webhooks → URL `https://<your-domain>/api/billing/webhook`, events `subscription.*`, and a secret in `RAZORPAY_WEBHOOK_SECRET`.

Use test mode keys until you're ready to charge.

### 8. Run

```bash
npm run dev
```

Open http://localhost:3000.

### 9. Job alerts (optional)

Referly can check for new jobs on a schedule and email each user the best new matches (from their own connected Gmail to itself, so no email service is needed). Users can turn this off in Settings.

1. Add `CRON_SECRET` to `.env.local` (any long random string).
2. Something has to call `/api/cron/alerts` with the header `Authorization: Bearer <CRON_SECRET>` a few times a day:
   - **On your own computer (Windows):** keep `npm run dev` (or `npm start`) running and schedule `npm run alerts` in Task Scheduler, for example at 9am, 1pm, 5pm and 9pm. Run it in the project folder.
   - **When deployed:** use any free scheduler, such as cron-job.org, to call `https://your-domain/api/cron/alerts` with that header. Vercel Cron also works (it sends the same header when `CRON_SECRET` is set).
3. Each run searches only for users who weren't searched in the last `ALERT_MIN_HOURS` (default 6), with one role and one location at a time (rotating). That's about 4 SerpAPI searches per user per run. SerpAPI's free plan is 100 searches a month, so on the free plan run it once a day for one user.

### 10. Find new jobs nonstop (recommended)

This is how Hopin shows a LinkedIn post that went up 2 minutes ago: it doesn't search when you click, it keeps searching all the time for everyone and pushes new matches into each feed. Referly now does the same.

1. Run `supabase/update-6-job-pool.sql` once in the Supabase SQL editor.
2. Set `CRON_SECRET` in `.env.local` (any long random text), if you haven't for alerts.
3. In a second terminal, next to `npm run dev`, run:

   ```bash
   npm run collector
   ```

   Leave it open. Every `INGEST_EVERY_MINUTES` (default 5) it pulls new jobs into one shared pool, matches each new job to every user, and adds the good matches to their feed. The dashboard picks them up by itself every minute, newest first.

What it reads:

- **Company career pages** (Greenhouse, Lever, Ashby public feeds): free and official, every run, new roles within minutes. Add companies with `ATS_BOARDS=greenhouse:groww,lever:cred,ashby:sarvam` (the name is the last part of the company's careers URL).
- **LinkedIn hiring posts from the last hour** (optional, closest to Hopin): make a free account at [apify.com](https://apify.com) (no card, $5 free usage a month), copy your API token from Settings → API & Integrations into `APIFY_TOKEN`. The defaults (4 posts every 60 minutes) stay inside the free $5. Raise `APIFY_MAX_POSTS` or lower `APIFY_EVERY_MINUTES` for more, at about $2 per 1,000 posts.
- **SerpAPI and JSearch** (today's jobs only): every `SEARCH_EVERY_MINUTES` (default 180), one role at a time, because their free plans have monthly limits.

When deployed, Supabase can call the collector for you: see `supabase/cron-ingest.sql`. (Vercel's free plan only runs cron once a day, so it can't do this.)

## Deploy

Vercel works out of the box: import the repo, add the same environment variables, and set `NEXT_PUBLIC_APP_URL` to the production URL. Then update the Supabase, Google and Razorpay redirect/webhook URLs to that domain.

## Rules the app follows

- Sends at most `DAILY_SEND_LIMIT` (default 25) emails per user per day, so Gmail accounts don't get flagged.
- Every email ends with an opt-out line. Each referral goes to one person only.

## What can't be fully automatic

- **LinkedIn Easy Apply, Naukri, Indeed, Workday, Greenhouse, Lever and most careers pages** need a login, a captcha, or a real browser. Referly sends the referral email and adds the job to "Needs your click" with the link.
- **Google Forms** are filled and submitted automatically when every required question can be answered truthfully from the profile. Forms that need a Google sign-in, have a file upload, or ask something only the user knows (salary, notice period, etc.) get a link with every known answer filled in, so the user checks it and presses Submit.
- **Guessed emails can bounce** (set an email check key to avoid this). Many bounces from one Gmail account can get it flagged as spam. Keep `DAILY_SEND_LIMIT` low (25 default; Gmail's own limit is about 500/day for personal accounts).
- Gmail tokens live in a table with no user-facing access; only the server reads them.
- To rename the product, change `APP_NAME` in `src/lib/config.ts`.

## Next steps

- Follow-up email a few days after no reply.
- Browser extension to fill ATS forms (Greenhouse, Lever, Workday) in the user's own browser.
- Bounce detection (needs the `gmail.readonly` scope, which requires Google's security review).
- React Native app reusing the same API routes.
