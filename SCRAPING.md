# Teletalk Government Jobs Scraping Notes

ChakriFit ingests Bangladesh government job circulars from the public Teletalk
Alljobs JSON API. Teletalk is the canonical source; the crawler does not use
third-party job websites.

## Listing Response Shape

`GET /api/v1/govt-jobs/list?page={n}&limit={k}` returns individual job
openings, not organization cards. Each item in `govtJobs` is one post with its
own numeric `id`, `job_id` (for example `GJOB13749`), `job_title`,
`organization_id`, vacancy, and deadline. The response also includes `count`,
the total number of active listings across all pages.

Example fields on each list item:

```json
{
  "id": 13749,
  "job_title": "Assistant Maintenance Engineer",
  "job_id": "GJOB13749",
  "vacancy": "01",
  "deadline_date": "2026-06-20T11:00:00.000Z",
  "organization_id": 1144,
  "job_utilities_govtorganization": {
    "name": "National Pension Authority(NPA)"
  }
}
```

Pagination stops when a page returns zero jobs, when the accumulated list
reaches `count`, or when a safety page cap is reached during full sync.

Clicking “View job” on the public site loads detail from
`/api/v1/govt-jobs/public-details?id={numericId}`. No separate openings
expansion endpoint is required for the list items above.

## Official Endpoints

| Purpose       | Method | Path                                              |
| ------------- | ------ | ------------------------------------------------- |
| Job listing   | GET    | `/api/v1/govt-jobs/list?page={n}&limit={k}`       |
| Job detail    | GET    | `/api/v1/govt-jobs/public-details?id={numericId}` |
| Organizations | GET    | `/api/v1/govt-organizations/list?skipLimit=YES`   |

Base URL: `https://alljobs.teletalk.com.bd`

The public listing page is a React SPA, so HTML scraping is not reliable. The
JSON list/detail endpoints are the source of truth for job metadata.

## Official PDF Resolution

`public-details` may include `advertisement_file`, usually as a relative path
under Teletalk media. The crawler resolves it as follows:

- Absolute `http`/`https` URLs are used as-is.
- Paths beginning with `/media/` are prefixed with
  `https://alljobs.teletalk.com.bd`.
- Other relative values are prefixed with
  `https://alljobs.teletalk.com.bd/media/`.

The resolved official PDF URL is saved to `jobs.circular_url`,
`jobs.source_url` when no better application URL exists, and
`parsed_json.circular_pdf_url`.

## PDF Text And Requirement Extraction

The Teletalk API provides listing metadata, while education, experience, quota,
fee, and salary details often live inside the official advertisement PDF.

The free default path is:

1. Fetch the official Teletalk PDF directly.
2. Use PDF.js to extract embedded text from digital PDFs without an API call.
3. If PDF.js returns too little text and `FIRECRAWL_API_KEY` is configured,
   send the PDF URL to Firecrawl's v2 scrape endpoint with PDF parsing and a
   capped page count.
4. Select up to 50,000 characters, preferring a window around the target post
   title while keeping the circular header.
5. Extract fields with ChakriFit's built-in TypeScript rules.
6. Save normalized requirements into the existing `jobs` table.

Firecrawl is optional and is used only for scanned or otherwise unreadable
PDFs. If no free text source is available, the Teletalk API row is still saved
with `requirements_status = unknown`.

Extraction is post-specific. Built-in rules look for the exact Teletalk job
title and avoid merging requirements from other posts where possible. If the
exact post cannot be confirmed, the result is marked `partial` with notes.

Optional paid paths for Landmark and Mistral remain in the codebase but are not
used unless `RESUME_PARSER_PROVIDER` or `EXTRACTION_PROVIDER` explicitly selects
them.

## Mapping To `jobs`

| `jobs` column             | Source                                                                                        |
| ------------------------- | --------------------------------------------------------------------------------------------- |
| `external_job_id`         | `teletalk:{detail.id}`                                                                        |
| `title`                   | Teletalk detail `job_title`                                                                   |
| `organization`            | Teletalk organization name                                                                    |
| `description`             | Advertisement number, vacancy, quota, fee, and parse notes                                    |
| `deadline`                | Teletalk detail `deadline_date`                                                               |
| `salary`                  | Extracted `salary_scale` when available                                                       |
| `age_limit`               | Teletalk age first, extracted age as fallback                                                 |
| `education_requirements`  | Extracted `required_degrees` and `required_subjects`                                          |
| `experience_requirements` | Extracted `min_experience_years` and `preferred_skills`                                       |
| `circular_url`            | Resolved official Teletalk PDF URL                                                            |
| `source_url`              | Teletalk application site, job source, or PDF URL                                             |
| `parsed_json`             | Teletalk API payload, extraction result, provider audit metadata, status, method, and PDF URL |

Expanded extraction fields, including GPA/class requirements, education notes,
grade, age cutoff/relaxation, quota and district restrictions, application
dates, selection process, required documents, special conditions, confidence,
and matched post title are stored in `parsed_json.llm`. No additional database
columns are required for these detailed fields.

## Requirement Status

`parsed_json.requirements_status` is:

- `parsed` when extraction finds meaningful education, age, or experience data.
- `partial` when extraction finds useful supporting data but key requirement
  fields are missing.
- `unknown` when no PDF exists, no text source is available, or extraction
  returns no useful data.

The job page offers authenticated users a re-parse action for unknown or partial
requirements. A database claim limits re-parsing to once per job per hour.
Unknown fields are labelled clearly, and users can request extraction from the
official circular.

## Cost Controls

- Quick crawl processes up to 30 jobs for testing; full sync paginates all
  active Teletalk listings (up to 100 pages).
- Every crawl enriches at most `MAX_PDF_ENRICHMENTS_PER_RUN` PDFs (8 by default),
  regardless of how many jobs are upserted.
- Full sync always upserts API rows even when the enrichment cap is reached; remaining
  jobs are saved with `requirements_status = unknown` or `partial`.
- Existing rows are not re-parsed when the same `circular_pdf_url` already has
  `requirements_status = parsed` and high post-match confidence.
- PDF processing is sequential with a short delay between files.
- Direct PDF.js extraction costs no API credits.
- Firecrawl PDF parsing is capped by `FIRECRAWL_MAX_PDF_PAGES` and is used only
  when direct text extraction fails.
- New PDF enrichment stops after `CRAWL_ENRICHMENT_BUDGET_MS`; remaining rows
  from the current page still save with their Teletalk metadata.
- A failed parse does not block saving the API-only job row.

## User Re-parse

Authenticated users can re-parse a single unparsed or partially parsed job from
the job detail page. A database-backed one-hour claim prevents duplicate OCR
requests for the same job. Run migration
`20261213000000_rate_limit_job_reparse.sql` before deploying the app.

## Required Configuration

- `EXTRACTION_PROVIDER`: defaults to `rules`.
- `FIRECRAWL_API_KEY`: optional scanned-PDF fallback.
- `FIRECRAWL_MAX_PDF_PAGES`: optional Firecrawl page cap; defaults to 8.
- `MAX_PDF_ENRICHMENTS_PER_RUN`: optional per-run cap; defaults to 8.
- `CRAWL_ENRICHMENT_BUDGET_MS`: optional time budget for new PDF enrichment.
- `PDF_TEXT_MAX_BYTES`: optional direct-download cap; defaults to 15 MiB.
- `PDF_TEXT_MAX_PAGES`: optional PDF.js page cap; defaults to 30.
- `PDF_TEXT_FETCH_TIMEOUT_MS`: optional PDF fetch timeout; defaults to 60000.
- `ADMIN_EMAIL`: controls who can trigger the in-app crawler.
- `CRON_SECRET`: protects the scheduled Supabase Edge Function.
- `SUPABASE_SERVICE_ROLE_KEY`: server-only key for crawler upserts.
