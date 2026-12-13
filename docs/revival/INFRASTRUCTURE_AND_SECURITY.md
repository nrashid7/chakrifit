# Infrastructure, Cost, and Security

## Current architecture

- TanStack Start/React on the existing Lovable-compatible runtime.
- Supabase Postgres, Auth, Storage, RLS, and scheduled Edge Function.
- Teletalk official JSON API and official PDF media.
- Mistral OCR plus post-scoped JSON extraction when a document is scanned.
- Deterministic matching on server functions with no per-user model calls.

## Cost model

Verified cost figures could not be collected from the owner's billing consoles in
this environment. The following is an operating model, not a price quote.

Intelligence processing is shared across users. User growth does not multiply OCR
calls. Cost scales primarily with changed circular documents, application reads,
database size, and compute.

| Scale                | Expected processing shape                                                         | Cost posture                                                                                       |
| -------------------- | --------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------- |
| Controlled pilot     | One daily source run, capped OCR/model calls, cached PDF text, low request volume | Existing free/low-cost tiers may stay within $0-10, but Mistral and vendor limits must be checked. |
| 1,000 active users   | Job reads dominate; extraction volume is nearly unchanged                         | Likely still within free or one low-tier paid plan; verify Supabase and hosting limits.            |
| 10,000 active users  | Paid database/hosting headroom and stronger observability likely needed           | Budget as platform overage plus AI extraction, not per-user AI.                                    |
| 100,000 active users | Dedicated caching, queueing, rate limits, and paid infrastructure required        | Re-architect operations before promising a fixed monthly estimate.                                 |

Monthly formula:

`platform overage + observed Mistral OCR pages x unit price + model extraction tokens x unit price`

The next step is to run one full Teletalk crawl with billing-visible credentials
and record actual document count, page count, model tokens, and latency.

## Security changes

- Critical/high dependency advisories removed from the lockfile.
- `crawl_runs` direct authenticated reads revoked; admin server code uses the
  service role.
- External application URLs validate HTTP/HTTPS before storage.
- Teletalk response payloads are schema-validated.
- OCR text is treated as untrusted circular content and is not executed.
- Resume storage remains private and user-folder scoped through storage policies.
- Matching explanations no longer send profile summaries to an external model.

## Remaining security work

- Add explicit request rate limits for public server functions and crawler admin
  endpoints.
- Verify hosted RLS policies after applying the migration.
- Add malware/content inspection or isolated parsing for uploaded resumes and
  externally retrieved PDFs.
- Run an authenticated user-isolation test with two accounts.
- Verify account deletion removes storage objects, profile rows, matches, and saved
  jobs.
- Exercise database backup and restore procedures.
- Review Teletalk access terms and document retention with the owner.
