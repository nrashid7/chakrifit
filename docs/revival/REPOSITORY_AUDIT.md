# ChakriFit Repository Audit

Audit date: 2026-12-12

## Verified baseline

- `npm run build`: passed.
- `npx tsc --noEmit`: passed.
- `npm run lint`: passed with no errors and 10 existing Fast Refresh warnings.
- `npm test`: 13 tests passed across eligibility and Teletalk adapter suites.
- `npm audit`: 0 known dependency vulnerabilities after upgrades.
- Landing page browser checks: desktop 1440px and mobile 390px rendered without
  console errors or horizontal overflow.

## Component classification

| Component                  | Classification                                       | Evidence and notes                                                                                                                                     |
| -------------------------- | ---------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| TanStack Start application | Working and verified                                 | Production build, type check, and browser shell checks passed.                                                                                         |
| Teletalk list API adapter  | Working and verified with live data                  | Returned HTTP 200 and `count: 334` on 2026-12-12.                                                                                                      |
| Teletalk detail API        | Working and verified with live data                  | Returned age, vacancy, application site, advertisement number, and PDF path for a live listing.                                                        |
| Official PDF delivery      | Working and verified                                 | Sampled Teletalk PDF returned HTTP 200, `application/pdf`, 2,270,545 bytes.                                                                            |
| PDF text extraction        | Partially implemented                                | `unpdf` returned only two characters from the sampled scanned PDF, so this confirms fallback OCR is needed but is not a complete extraction benchmark. |
| Mistral OCR and extraction | Implemented but unverified in this environment       | Requires `MISTRAL_API_KEY`; no key was available. Existing prompts had a multi-position merge risk, which was corrected.                               |
| Eligibility engine         | Implemented and fixture-tested                       | Replaced score-only matching with five explicit states and requirement-level reasons.                                                                  |
| Per-user AI explanations   | Removed from matching runtime                        | Explanations are deterministic and generated from extracted requirements. Resume parsing can still use AI.                                             |
| Public job browsing        | Implemented and build-verified                       | `/jobs` and `/jobs/:jobId` are now outside the authenticated route tree. Database-backed runtime verification is pending credentials.                  |
| Supabase schema            | Improved, migration not applied                      | Additive migration exists at `supabase/migrations/20261212210000_revival_foundation.sql`.                                                              |
| Hosted database status     | No ChakriFit project found                          | Both connected Supabase accounts were enumerated; neither contains ChakriFit. No production schema/data mutation was attempted.                        |
| Scheduled Edge crawler     | Partially updated, not deployed                      | Reliability and OCR caching were added, but deployment and a live scheduled run were not performed.                                                    |
| Admin operations           | Working by code inspection, unverified in production | Admin email gate and crawl-run polling exist. Hosted authorization was not tested.                                                                     |
| Tests                      | Improved                                             | No tests existed at baseline; 12 focused unit tests were added.                                                                                        |
| Security posture           | Improved, not release-cleared                        | Critical dependency findings were removed and crawl-run reads were restricted, but rate limits, hosted RLS verification, and backup drills remain.     |
| Hosting configuration       | Vercel build verified                                | Local Nitro build targets Vercel Node 22. No ChakriFit Vercel project exists in the connected team yet.                                                 |
| Lovable runtime             | Removed                                              | Auth, build wrapper, AI gateway, error reporting, package registry lock, and direct dependencies were removed.                                          |
| Documentation              | Updated                                             | This audit and the companion revival documents reflect tested versus unverified states.                                                               |

## Issues corrected in this slice

- Any visitor had to sign in before browsing jobs.
- Missing age, education, or experience data could still produce inflated match
  scores and confirmed eligibility.
- The model returned only `eligible`, `partial`, or `not_eligible`.
- Match recomputation called an LLM for top matches on every profile update.
- Multiple posts sharing one circular PDF repeated OCR unnecessarily.
- Source URL and application URL handling did not validate protocols.
- Jobs had no canonical application URL, Bangla title, active state, source
  publication date, last-checked time, or data-quality summary.
- Expired jobs remained active unless a separate cleanup process changed them.
- Authenticated users could directly read crawl diagnostics.
- The baseline lockfile had 7 critical and 10 high dependency advisories.

## Remaining release blockers

1. Apply and verify the additive Supabase migration on a staging project.
2. Run live Teletalk ingestion with Mistral configured and record actual OCR and
   extraction costs.
3. Build and human-review a representative circular evaluation set. The prompt's
   50-circular target has not been completed.
4. Deploy and invoke the updated Edge function with the real `CRON_SECRET`.
5. Verify hosted RLS, admin access, account deletion, and backup recovery.
6. Add abuse controls to public server functions and validate document handling
   for malicious PDFs.
7. Confirm the domain, production canonical URL, and acceptable use position for
   the Teletalk API.
