# ChakriFit Deployment Guide

This guide covers the free ChakriFit launch: private resume storage, free
resume and circular parsing, daily Teletalk ingestion, deterministic
eligibility scoring, saved jobs, and official circular links.

Managed application submission remains behind feature flags. Keep both flags
`false` until billing, Teletalk operations, and SMS infrastructure are ready.

## 1. Supabase Setup

Create or select the ChakriFit Supabase project, link it, and apply every
migration:

```bash
supabase link --project-ref <chakrifit-project-ref>
supabase db push
```

The migrations create application tables, private storage buckets, RLS
policies, job re-parse rate limiting, resume parsing rate limiting, and
free-launch access restrictions.

Confirm these Auth settings in the Supabase dashboard:

- Site URL is the production origin.
- Redirect URLs include `https://<production-origin>/dashboard` and the local
  development equivalent.
- Email confirmation is enabled if you want verified email addresses before
  entering the dashboard.
- Google OAuth is configured only if `VITE_GOOGLE_OAUTH_ENABLED=true`.

The `resumes` bucket is private and limited by migration to 10 MiB with PDF,
DOCX, and plain-text MIME types. The `applicant-copies` bucket remains private
for the later managed-applications feature.

## 2. Environment

Browser-visible build values:

| Variable                            | Required | Purpose                                                            |
| ----------------------------------- | -------- | ------------------------------------------------------------------ |
| `VITE_SUPABASE_URL`                 | Yes      | Public Supabase project URL.                                       |
| `VITE_SUPABASE_PUBLISHABLE_KEY`     | Yes      | Public publishable/anon key.                                       |
| `VITE_GOOGLE_OAUTH_ENABLED`         | No       | `true` only after Google OAuth is configured. Defaults to `false`. |
| `VITE_MANAGED_APPLICATIONS_ENABLED` | No       | Keep `false` for the free launch.                                  |

Server-only values:

| Variable                    | Required | Purpose                                                                                                             |
| --------------------------- | -------- | ------------------------------------------------------------------------------------------------------------------- |
| `SUPABASE_URL`              | Yes      | Supabase project URL used by server functions.                                                                      |
| `SUPABASE_PUBLISHABLE_KEY`  | Yes      | Public Supabase key used to verify user JWTs. `SUPABASE_ANON_KEY` is also accepted.                                 |
| `SUPABASE_SERVICE_ROLE_KEY` | Yes      | Server-only key for trusted updates, storage signing, and rate-limit claims. Never expose it with a `VITE_` prefix. |
| `ADMIN_EMAIL`               | Yes      | Email allowed to trigger and cancel manual crawls.                                                                  |
| `CRON_SECRET`               | Yes      | Shared secret protecting the scheduled Edge Function.                                                               |

Free extraction defaults:

| Variable                      | Default    | Purpose                                                                                                                            |
| ----------------------------- | ---------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| `RESUME_PARSER_PROVIDER`      | `rules`    | Built-in resume parser. No external model or API key is required.                                                                  |
| `EXTRACTION_PROVIDER`         | `rules`    | Built-in circular parser. No external model or API key is required.                                                                |
| `FIRECRAWL_API_KEY`           | unset      | Optional fallback for scanned PDFs. Firecrawl parses PDFs and can OCR them.                                                        |
| `FIRECRAWL_MAX_PDF_PAGES`     | `8`        | Caps Firecrawl PDF pages per circular to control free-plan usage.                                                                  |
| `PDF_TEXT_MAX_BYTES`          | `15728640` | Caps direct official PDF downloads handled by PDF.js.                                                                              |
| `PDF_TEXT_MAX_PAGES`          | `30`       | Caps pages read by PDF.js.                                                                                                         |
| `PDF_TEXT_FETCH_TIMEOUT_MS`   | `60000`    | Timeout for direct Teletalk PDF downloads before optional Firecrawl fallback.                                                      |
| `MAX_PDF_ENRICHMENTS_PER_RUN` | `8`        | Caps PDF enrichment attempts per crawler run.                                                                                      |
| `CRAWL_ENRICHMENT_BUDGET_MS`  | `180000`   | Vercel manual-reparse budget. The Supabase Edge Function uses `120000` to stay inside the Free Plan's 150-second wall-clock limit. |

Paid providers are optional and off by default. Set these only when you
intentionally want paid resources:

- `RESUME_PARSER_PROVIDER=landmark`, `LANDMARK_API_KEY`, `LANDMARK_MODEL`,
  `LANDMARK_REQUEST_TIMEOUT_MS`.
- `EXTRACTION_PROVIDER=landmark` with Mistral OCR for scanned PDFs.
- `OCR_PROVIDER=mistral`, `EXTRACTION_PROVIDER=mistral`, `MISTRAL_API_KEY`,
  `MISTRAL_EXTRACTION_MODEL`.

`VITE_*` values are embedded in browser assets. Treat everything else as secret.

## 3. Free Extraction Path

The default launch uses no paid AI provider:

1. Resumes are read in the browser with PDF.js or Mammoth. ChakriFit's built-in
   TypeScript rules extract profile fields. The user reviews and edits every
   field before saving.
2. The crawler fetches official Teletalk PDFs and uses PDF.js to read embedded
   text from digital circulars. Built-in rules extract requirements.
3. If a circular is scanned and PDF.js cannot read enough text, the crawler uses
   Firecrawl's PDF parser when `FIRECRAWL_API_KEY` is configured. Firecrawl is
   metered by PDF page, so pages and per-run enrichment are capped.
4. If no text can be obtained, the job still saves with its Teletalk metadata
   and `requirements_status = unknown`.

Tesseract.js, PaddleOCR, and Docling are open source, but their OCR/runtime
footprint is too heavy for a low-resource Vercel Function or Supabase Edge
Function. Reading embedded PDF text first and using Firecrawl only for scanned
fallbacks avoids paying for or hosting that compute.

Landmark and Mistral remain optional code paths for later, but are not called
unless the provider variables explicitly select them. Landmark requests are
billable and not idempotent, so timeouts are never retried automatically. Paid
resume extraction is rate-limited to 10 requests per user per rolling hour.

## 4. Build And Deploy On Vercel

The Vercel project is `nrashid7s-projects/chakrifit`. Add the required
Production and Preview environment variables in Vercel before deploying. Set
`NITRO_PRESET=vercel` in Vercel.

Install from the lockfile, run all checks, and build:

```bash
npm ci
npm run check
```

The build writes client and server assets under `dist/`. Use Node.js 22.
The build command constrains Node heap to 2048 MiB so Nitro builds reliably in
smaller environments.

For a direct CLI release:

```bash
vercel link --yes --team team_hokepjZJa4tHYnvZTJ4dpGys --project prj_6O5L4QrPfDvy9r6Aq0ljeIW8pZY8
vercel pull --environment=production
vercel build --prod
vercel deploy --prebuilt --prod
```

After deployment, verify:

```bash
curl -I https://chakrifit.vercel.app/
```

The response should be served over HTTPS with `X-Content-Type-Options`,
`X-Frame-Options`, `Referrer-Policy`, and `Permissions-Policy` headers.

## 5. Scheduled Crawler

Set these Supabase Edge Function secrets:

- `FIRECRAWL_API_KEY` (optional; required only for scanned-PDF OCR fallback)
- `FIRECRAWL_MAX_PDF_PAGES` (optional, defaults to `8`)
- `MAX_PDF_ENRICHMENTS_PER_RUN` (optional, defaults to `8`)
- `CRAWL_ENRICHMENT_BUDGET_MS` (optional, defaults to `120000`; keep at or
  below `120000` on the Free Plan)
- `SUPABASE_URL`
- `SUPABASE_SERVICE_ROLE_KEY`
- `CRON_SECRET`

Paid-provider secrets are needed only when the provider variables explicitly
select Landmark or Mistral.

Deploy the function:

```bash
supabase functions deploy crawl-jobs --project-ref <chakrifit-project-ref>
```

Schedule it from the Supabase SQL editor:

```sql
CREATE EXTENSION IF NOT EXISTS pg_cron;
CREATE EXTENSION IF NOT EXISTS pg_net WITH SCHEMA extensions;

SELECT cron.schedule(
  'chakrifit-crawl-daily',
  '0 3 * * *',
  $$
  SELECT net.http_post(
    url := 'https://<chakrifit-project-ref>.supabase.co/functions/v1/crawl-jobs',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'Authorization', 'Bearer <SUPABASE_ANON_KEY>',
      'x-cron-secret', '<CRON_SECRET>'
    ),
    body := jsonb_build_object('limit', 20),
    timeout_milliseconds := 140000
  );
  $$
);
```

The function rejects requests without the matching `x-cron-secret`.

## 6. Managed Applications Later

Managed applications remain unavailable to free users because
`VITE_MANAGED_APPLICATIONS_ENABLED=false` hides all entry points and the
`createApplication` server function requires an active entitlement. Do not
enable the flag until billing, Teletalk operations, Textbee, and the gateway
callback are configured and verified.

## 7. Free-Launch Checklist

| Check                    | Expected result                                                                                    |
| ------------------------ | -------------------------------------------------------------------------------------------------- |
| Open `/` logged out      | Landing page renders over HTTPS with security headers.                                             |
| Sign up and sign in      | Normal user reaches dashboard without seeing Applications or Application ops.                      |
| Upload resume            | Browser text extraction and built-in rules populate editable fields with no paid API call.         |
| Upload scanned resume    | User can enter details manually.                                                                   |
| Save profile             | Education, experience, DOB, and skills persist and matches recompute.                              |
| Browse and save jobs     | Jobs and requirement status render, and saved records persist.                                     |
| Crawl a digital PDF      | PDF.js reads embedded text and built-in rules populate requirements.                               |
| Crawl a scanned PDF      | Firecrawl fallback runs only when configured; otherwise the job saves with `unknown` requirements. |
| Re-parse a circular      | One request per job per hour is enforced.                                                          |
| Delete resume or account | Private storage, profile, matches, saved jobs, and linked application data are removed.            |
| Check daily schedule     | `SELECT * FROM cron.job;` lists `chakrifit-crawl-daily`.                                           |
