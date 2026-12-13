# ChakriFit Deployment Guide

This document covers the secrets and checks needed to deploy a fresh ChakriFit
instance.

## 1. Vercel Environment Variables

Configure these in the ChakriFit Vercel project's Production, Preview, and
Development environments as appropriate. Keep server-only values out of all
`VITE_` variables.

| Variable | Purpose |
| --- | --- |
| `VITE_SUPABASE_URL` | Public Supabase project URL used by the browser. |
| `VITE_SUPABASE_PUBLISHABLE_KEY` | Public Supabase publishable key used by the browser. |
| `SUPABASE_URL` | Supabase project URL used by server functions. |
| `SUPABASE_PUBLISHABLE_KEY` | Publishable key used by authenticated server requests. |
| `SUPABASE_SERVICE_ROLE_KEY` | Server-only key for trusted database operations. |
| `MISTRAL_API_KEY` | Server-only key for OCR, resume parsing, and match explanations. |
| `MISTRAL_EXTRACTION_MODEL` | Optional model override; defaults to `mistral-medium-latest`. |
| `ADMIN_EMAIL` | Controls admin-only manual crawling and operations. |
| `CRON_SECRET` | Protects the scheduled Supabase Edge Function. |

Do not expose these values in client-side code or commit real values to the
repository.

Apply database migrations to the existing Supabase project before deploying:

```bash
supabase db push --project-ref <your-project-ref>
```

Configure Google as a provider in Supabase Auth and allow the production and
preview app URLs in the Auth redirect URL list. The app now calls Supabase Auth
directly through Supabase Auth.

## 2. Required Supabase Edge Function Secrets

Set these in your Supabase project dashboard under Edge Functions Secrets.

| Secret                      | Purpose                                                                             |
| --------------------------- | ----------------------------------------------------------------------------------- |
| `MISTRAL_API_KEY`           | Used by `crawl-jobs` for Mistral OCR and structured extraction.                       |
| `MISTRAL_EXTRACTION_MODEL`  | Optional model override; defaults to `mistral-medium-latest`.                        |
| `SUPABASE_URL`              | Supabase project URL. This may be injected automatically, but verify it is present. |
| `SUPABASE_SERVICE_ROLE_KEY` | Service role key used by the Edge Function to upsert `public.jobs` with RLS bypass. |
| `CRON_SECRET`               | Shared secret sent by `pg_cron` as the `x-cron-secret` header.                      |

Firecrawl is no longer required.

## 3. Managed Applications (initial operations workflow)

Apply these migrations before enabling managed applications:

```bash
supabase db push --project-ref <your-project-ref>
```

Set the following server-side secrets. Never put gateway or encryption keys in
the browser environment:

| Secret | Purpose |
| --- | --- |
| `APPLICATION_CREDENTIALS_ENCRYPTION_KEY` | 32-byte AES key encoded as 64 hex characters for Teletalk credentials. Generate with `openssl rand -hex 32`. |
| `TELETALK_GATEWAY_URL` | Authenticated SMS gateway outbound REST endpoint. |
| `TELETALK_GATEWAY_TOKEN` | Bearer token used for SMS dispatch. |
| `TELETALK_SIM_NUMBER` | Teletalk prepaid SIM number assigned to the gateway. |
| `TELETALK_GATEWAY_WEBHOOK_SECRET` | Shared secret sent as `x-gateway-secret` by inbound SMS callbacks. |

Deploy the callback function:

```bash
supabase functions deploy teletalk-gateway --project-ref <your-project-ref>
```

Configure the gateway to POST inbound SMS JSON as `{ "from": "16222", "body": "...", "message_id": "..." }` to the deployed function URL, with the webhook secret header. Configure outbound dispatch to accept `{ "to", "from", "message", "correlation_id", "application_id" }` and return a non-error HTTP status only after it queues the SMS.

The first SMS is dispatched after an operator marks a submitted application and supplies its User ID and post code. A reply is automatically processed only when exactly one payment flow is active on the gateway SIM and the reply includes a recognizable PIN. Ambiguous messages, unsupported reply formats, and send failures return the case to operations. Configure one active Teletalk payment transaction per SIM at a time.

Application entitlements are inactive by default. Until a billing provider is connected, an administrator must activate subscriber access in **Application ops** using the authenticated account UUID. The initial release does not automate Teletalk form submission: an operator must work the application queue and record the actual result. Do not mark an application submitted or paid unless Teletalk confirms it. CAPTCHA challenges remain an operations task; the app does not solve or bypass them.

The operations page can upload private applicant-copy PDFs. A subscriber receives a 60-second signed download link. Credentials are stored encrypted at rest; keep the encryption key stable and back it up securely. Losing the key makes saved credentials unreadable.

## 4. Deploy The App To Vercel

Connect the `nrashid7/chakrifit` GitHub repository to the Vercel project. Set
the framework to TanStack Start if Vercel does not detect it automatically.
Branch pushes create preview deployments; the configured production branch
deploys to production.

## 5. Deploy The Edge Function

From the repository root:

```bash
supabase functions deploy crawl-jobs --project-ref <your-project-ref>
```

Replace `<your-project-ref>` with your Supabase project reference.

## 6. Schedule The Daily Crawler

Run this SQL inside the Supabase SQL Editor:

```sql
CREATE EXTENSION IF NOT EXISTS pg_cron;
CREATE EXTENSION IF NOT EXISTS pg_net;

SELECT cron.schedule(
  'chakrifit-crawl-daily',
  '0 3 * * *',
  $$
  SELECT net.http_post(
    url     := 'https://<project-ref>.supabase.co/functions/v1/crawl-jobs',
    headers := jsonb_build_object(
      'Content-Type',   'application/json',
      'Authorization',  'Bearer <SUPABASE_ANON_KEY>',
      'x-cron-secret',  '<CRON_SECRET>'
    ),
    body    := jsonb_build_object('limit', 20)
  );
  $$
);
```

Replace:

- `<project-ref>` with your Supabase project reference.
- `<SUPABASE_ANON_KEY>` with your Supabase anon/publishable key.
- `<CRON_SECRET>` with the shared secret configured above.

To unschedule:

```sql
SELECT cron.unschedule('chakrifit-crawl-daily');
```

## 7. Post-Deployment Checklist

| #   | Test                                           | Expected result                                                                         |
| --- | ---------------------------------------------- | --------------------------------------------------------------------------------------- |
| 1   | Sign up as a normal user                       | Account is created and redirected to onboarding.                                        |
| 2   | Upload resume                                  | Resume parses successfully through the Mistral API.                                     |
| 3   | Add or edit education                          | Changes save to the user profile.                                                       |
| 4   | Find matching jobs                             | Dashboard shows matched jobs with scores.                                               |
| 5   | Open job detail page                           | Job metadata, requirements status, circular link, and match status are visible.         |
| 6   | Save job                                       | Job appears in Saved.                                                                   |
| 7   | Confirm normal user cannot see Fetch circulars | The admin crawler button is hidden.                                                     |
| 8   | Log in as `ADMIN_EMAIL` user                   | Admin user is authenticated.                                                            |
| 9   | Confirm admin can see Fetch circulars          | Admin user sees the manual crawl button.                                                |
| 10  | Run manual crawl once                          | Crawl completes and jobs are inserted or updated.                                       |
| 11  | Confirm a Teletalk PDF job                     | `circular_url` points to the official Teletalk PDF.                                     |
| 12  | Confirm OCR enrichment                         | At least one parseable PDF populates education or experience requirements.              |
| 13  | Confirm OCR fallback                           | Failed OCR still saves the job and offers a rate-limited re-parse action.                |
| 14  | Confirm daily crawler schedule                 | `SELECT * FROM cron.job;` shows `chakrifit-crawl-daily`.                                |
