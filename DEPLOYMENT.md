# ChakriFit Deployment Guide

This document covers the secrets and checks needed to deploy a fresh ChakriFit
instance.

## 1. Vercel Environment Variables

Set the browser-safe variables for Production, Preview, and Development where
needed. Keep service role keys and API keys server-only.

| Secret            | Purpose                                                                                                |
| ----------------- | ------------------------------------------------------------------------------------------------------ |
| `VITE_SUPABASE_URL` / `SUPABASE_URL` | Supabase project URL for browser and server integrations. |
| `VITE_SUPABASE_PUBLISHABLE_KEY` / `SUPABASE_PUBLISHABLE_KEY` | Supabase publishable key. |
| `SUPABASE_SERVICE_ROLE_KEY` | Server-only key used for trusted database operations. |
| `ADMIN_EMAIL` | Gates the admin-only Fetch circulars action. |
| `MISTRAL_API_KEY` | Server-only key for resume parsing and official PDF OCR. |
| `RESUME_MODEL` | Optional Mistral chat model; defaults to `mistral-small-latest`. |
| `CRON_SECRET` | Protects the scheduled Supabase Edge Function. |

Do not expose these values in client-side code or commit real values to the
repository.

## 1a. Apply Database Migration

Apply:

```text
supabase/migrations/20261212210000_revival_foundation.sql
```

before deploying this application version. The migration is additive and adds
canonical Teletalk fields, active-job lifecycle fields, OCR document caching,
five-state match statuses, and tighter crawl-run access.

Run the migration on a staging project first. Do not edit production data or
replay historical migrations blindly.

## 2. Required Supabase Edge Function Secrets

Set these in your Supabase project dashboard under Edge Functions Secrets.

| Secret                      | Purpose                                                                             |
| --------------------------- | ----------------------------------------------------------------------------------- |
| `MISTRAL_API_KEY`           | Used by `crawl-jobs` for Mistral OCR and Mistral Small JSON extraction.             |
| `SUPABASE_URL`              | Supabase project URL. This may be injected automatically, but verify it is present. |
| `SUPABASE_SERVICE_ROLE_KEY` | Service role key used by the Edge Function to upsert `public.jobs` with RLS bypass. |
| `CRON_SECRET`               | Shared secret sent by `pg_cron` as the `x-cron-secret` header.                      |

Firecrawl is no longer required.

## 3. Deploy The Edge Function

From the repository root:

```bash
supabase functions deploy crawl-jobs --project-ref <your-project-ref>
```

Replace `<your-project-ref>` with your Supabase project reference.

## 4. Schedule The Daily Crawler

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

## 5. Post-Deployment Test Checklist

| #   | Test                                           | Expected result                                                                         |
| --- | ---------------------------------------------- | --------------------------------------------------------------------------------------- |
| 1   | Sign up as a normal user                       | Account is created and redirected to onboarding.                                        |
| 2   | Upload resume                                  | Resume parses successfully via AI.                                                      |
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
| 13  | Confirm OCR fallback                           | Failed OCR still saves the job and UI says `Not parsed yet - verify official circular`. |
| 14  | Confirm daily crawler schedule                 | `SELECT * FROM cron.job;` shows `chakrifit-crawl-daily`.                                |
