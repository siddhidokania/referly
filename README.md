# Referly

Upload your resume once. Referly finds fresh job openings that match it, and with one click finds a person at the company, writes a personal referral request, and sends it from your own Gmail.

**Stack:** Next.js 16 (App Router) · Supabase (auth, Postgres, storage) · Claude (resume parsing, LinkedIn post reading, email writing) · SerpAPI (Google Jobs + LinkedIn hiring posts) · JSearch · Hunter.io · Gmail API · Razorpay subscriptions.

## What's in it

| Feature | Where |
|---|---|
| Email/password and Google login | `src/components/auth-form.tsx`, `src/proxy.ts` |
| Resume upload, parsed by Claude into a profile | `src/app/api/resume`, `src/lib/ai.ts` |
| Preferences: roles, locations, current location, team size, remote | `src/components/profile-form.tsx` |
| Job discovery: Google Jobs, JSearch, public LinkedIn hiring posts | `src/lib/jobs/` |
| Ranking against the profile (title, skills, location, recency, team size) | `src/lib/jobs/rank.ts` |
| One-click apply: contact finder + AI email + Gmail send | `src/app/api/apply`, `src/lib/contacts.ts`, `src/lib/gmail.ts` |
| Optional "Review before sending" with editable draft | `src/components/review-dialog.tsx` |
| 10 free applications, then ₹199 / 2 weeks, 25 emails/day cap | `src/lib/billing.ts`, `src/app/api/billing/` |

LinkedIn and Naukri are never scraped directly. Their listings arrive through Google Jobs and JSearch, and LinkedIn hiring posts are found through Google search results.

## Setup

### 1. Install

```bash
npm install
cp .env.example .env.local
```

### 2. Supabase

1. Create a project at [supabase.com](https://supabase.com).
2. SQL editor → paste and run `supabase/schema.sql`.
3. Project settings → API Keys → copy the URL, publishable key and secret key into `.env.local`.
4. Authentication → URL configuration: set Site URL to your app URL and add `http://localhost:3000/auth/callback` (and your production `/auth/callback`) to redirect URLs.
5. Optional: Authentication → Providers → Google, to enable "Continue with Google".

### 3. Claude

Optional. Create an API key at [console.anthropic.com](https://console.anthropic.com) and set `ANTHROPIC_API_KEY`.

Without a key the app still works: resume text is pulled out of the PDF/DOCX/TXT and skills are found by keyword (the user checks and edits them in the profile form), LinkedIn posts are read with simple patterns, and referral emails come from a template the user can edit before sending. If a Claude call fails (for example no credits), the app falls back the same way.

### 4. Job sources

- [SerpAPI](https://serpapi.com) → `SERPAPI_KEY` (Google Jobs and LinkedIn post search).
- [RapidAPI JSearch](https://rapidapi.com/letscrape-6bRBa3QguO5/api/jsearch) → `RAPIDAPI_KEY`.

One of the two is enough to start; both give the best coverage.

### 5. Contact finder

Optional. [Hunter.io](https://hunter.io) → `HUNTER_API_KEY`. Without it, Apply asks the user to type the email of someone at the company. Each apply uses one domain search plus up to three verifications.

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

## Deploy

Vercel works out of the box: import the repo, add the same environment variables, and set `NEXT_PUBLIC_APP_URL` to the production URL. Then update the Supabase, Google and Razorpay redirect/webhook URLs to that domain.

## Rules the app follows

- Sends at most `DAILY_SEND_LIMIT` (default 25) emails per user per day, so Gmail accounts don't get flagged.
- Every email ends with an opt-out line, and only goes to addresses that pass verification.
- Gmail tokens live in a table with no user-facing access; only the server reads them.
- To rename the product, change `APP_NAME` in `src/lib/config.ts`.

## Next steps

- Daily background job search and email digest (Supabase cron or Vercel cron calling `/api/jobs/refresh` per user).
- Follow-up email a few days after no reply.
- Attach the resume PDF to referral emails.
- React Native app reusing the same API routes.
