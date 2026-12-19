# crawl-jobs

Daily background crawler for Bangladesh government job circulars.

This scheduled function uses the same official-source strategy as the in-app
admin crawler:

1. Fetch jobs from the public Teletalk Alljobs API.
2. Fetch each official public-details payload.
3. Resolve `advertisement_file` to the official Teletalk PDF under `/media/`.
4. In the free default mode, use Firecrawl's PDF parser when `FIRECRAWL_API_KEY`
   is configured, then extract education, experience, age, salary, quota,
   vacancy, and fee fields with ChakriFit's built-in rules.
5. If Firecrawl is not configured, save the Teletalk API row with
   `requirements_status = unknown`.
6. Optional Landmark or Mistral paths run only when `EXTRACTION_PROVIDER` is
   explicitly set to that provider.
7. Upsert into `public.jobs` using `external_job_id = teletalk:{id}`.

## Required Secrets

- `FIRECRAWL_API_KEY` (optional): scanned-PDF OCR/parse fallback.
- `FIRECRAWL_MAX_PDF_PAGES` (optional): defaults to `8`.
- `MAX_PDF_ENRICHMENTS_PER_RUN` (optional): defaults to `8`.
- `CRAWL_ENRICHMENT_BUDGET_MS` (optional): defaults to `220000`.
- `CRON_SECRET`: shared secret; callers must send it as `x-cron-secret`.
- `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`: injected automatically by
  Supabase in most projects, but verify they exist.

Optional paid paths additionally use `MISTRAL_API_KEY`, `LANDMARK_API_KEY`,
and their provider settings.

The function rejects requests without a matching `x-cron-secret` header.

## Manual Invocation

```bash
curl -X POST 'https://<project-ref>.supabase.co/functions/v1/crawl-jobs' \
  -H 'Authorization: Bearer <SUPABASE_ANON_KEY>' \
  -H 'x-cron-secret: <CRON_SECRET>' \
  -H 'Content-Type: application/json' \
  -d '{"limit": 20}'
```

## Scheduling Daily With `pg_cron`

```sql
create extension if not exists pg_cron;
create extension if not exists pg_net;

select cron.schedule(
  'chakrifit-crawl-daily',
  '0 3 * * *',
  $$
  select net.http_post(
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

To unschedule:

```sql
select cron.unschedule('chakrifit-crawl-daily');
```

## Cost Controls

- At most `MAX_PDF_ENRICHMENTS_PER_RUN` (8 by default) PDFs are enriched per
  run. New, never-attempted circulars are
  selected ahead of failed attempts so failures do not block the backlog.
- Existing rows with the same `circular_pdf_url` and
  `requirements_status = parsed` are not re-parsed.
- Enrichment calls run sequentially with a short delay.
- New PDF enrichment stops when the run time budget is reached; remaining API
  rows still save with their Teletalk metadata.
- API-only rows are still saved if parsing fails or no free text source is
  configured.
