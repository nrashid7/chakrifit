# Research and Source Evidence

Research date: 2026-12-12

## Live source results

### Teletalk AllJobs

The official public API is the strongest launch source:

- List: `https://alljobs.teletalk.com.bd/api/v1/govt-jobs/list`
- Detail: `https://alljobs.teletalk.com.bd/api/v1/govt-jobs/public-details`
- Live list count on the test date: 334 active positions.
- The API exposes stable IDs, Bangla and English titles, organization, vacancy,
  publication/deadline dates, age limits, application site, advertisement number,
  and official PDF path.
- The list is already position-level rather than circular-card-level. This fits the
  canonical position model.
- Official PDFs resolve under `/media/public/uploads/governments/jobs/...`.

Limitations:

- No documented public API contract or usage policy was found during this audit.
- `/robots.txt` and `/sitemap.xml` return the SPA HTML rather than crawler policy.
- Requests should remain low-volume, cached, attributed, and easy to disable.
- Page structure can change without notice; adapter schema validation now fails
  loudly rather than silently publishing malformed data.

### Source integration recommendation

| Priority | Source                                     | Method                                                         | State           |
| -------- | ------------------------------------------ | -------------------------------------------------------------- | --------------- |
| 1        | Teletalk AllJobs                           | Official JSON list/detail API plus official PDF                | Live-tested     |
| 2        | Teletalk media                             | Official PDF; OCR only because sampled PDFs can be scanned     | Live-tested     |
| 3        | Individual ministry/department portals     | Source-specific adapters after permission and structure review | Not implemented |
| 4        | BPSC, Bangladesh Bank, public universities | Dedicated adapters and document monitoring                     | Not implemented |
| 5        | Private ATS feeds and career APIs          | Add only when they expose stable public feeds                  | Deferred        |

Do not combine many speculative scrapers into the first release. A reliable
Teletalk-only pilot is more useful than shallow nationwide coverage.

## Competitor observations

| Product    | Public observation                                                                                                           | Implication                                                      |
| ---------- | ---------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------- |
| Bdjobs     | Homepage describes itself as the largest job site; robots policy disallows general crawlers and allows selected search bots. | Broad private-sector coverage, but do not scrape against policy. |
| CircularBD | Homepage lists government/private circulars; sitemap exposed 49 URLs.                                                        | Strong SEO presentation and circular aggregation.                |
| Kamla.bd   | Bangla-first, verified-circular positioning; sitemap exposed 1,668 URLs.                                                     | Local-language trust and freshness are competitive signals.      |
| Talenthic  | Public site returned a “coming soon” page.                                                                                   | Not an active competitive benchmark yet.                         |
| Chakri.com | Public request returned HTTP 523 during testing.                                                                             | Availability could not be verified.                              |

Public landing-page evidence supports a differentiation around structured,
explainable eligibility and official-source provenance rather than raw circular
volume. It does not prove that no competitor offers matching; that claim should
not be used in marketing.

## Open-source and library evaluation

GitHub metadata observed on 2026-12-12:

| Candidate          | License      | Observation          | Decision                                                                                                    |
| ------------------ | ------------ | -------------------- | ----------------------------------------------------------------------------------------------------------- |
| Crawl4AI           | Apache-2.0   | 88.9k stars, active  | Rejected for this source because Teletalk exposes JSON; useful later for official HTML portals.             |
| Scrapy             | BSD-3-Clause | 65.9k stars, active  | Rejected for launch; unnecessary deployment surface for one JSON API.                                       |
| Crawlee            | Apache-2.0   | 26.8k stars, active  | Rejected for launch; useful if many JavaScript-rendered portals are added.                                  |
| Playwright         | Apache-2.0   | 102.4k stars, active | Not used in production ingestion; official JSON is lighter. Keep for future portal discovery and E2E tests. |
| changedetection.io | Apache-2.0   | 36.4k stars, active  | Good fit for future fallback source monitoring, not needed for the API-first pilot.                         |
| Docling            | MIT          | 71.9k stars, active  | Strong document option, but heavier than needed for a serverless first release.                             |
| PyMuPDF            | AGPL-3.0     | 11.3k stars, active  | Rejected because the AGPL obligation and service model need explicit legal review.                          |
| OCRmyPDF           | MPL-2.0      | 35.6k stars, active  | Rejected for serverless launch because Tesseract and system dependencies increase cost.                     |
| PaddleOCR          | Apache-2.0   | 94.3k stars, active  | Not selected initially; Bengali performance and deployment cost need benchmarking.                          |
| Tesseract          | Apache-2.0   | 77.9k stars, active  | Viable low-cost fallback, but Bengali layout quality was not benchmarked here.                              |
| unpdf              | MIT          | Small PDF.js wrapper | Installed for deterministic PDF text tests. It exposed scanned-PDF fallback need.                           |

Selected approach: Teletalk JSON adapter, `unpdf` for text-capability checks,
Mistral OCR only for scanned circulars, and Mistral Small for post-scoped
structured extraction. OCR text is cached by document URL and reused by every
position in the same circular.

## Cross-project reuse

- CourierWise: reused the proven TanStack Start + Supabase server-function
  structure and the principle that canonical data is maintained once and served
  to many comparisons. No CourierWise business logic was copied.
- OrderShune: reused the design lessons around adapter boundaries, OCR fallback,
  deterministic reconciliation, canonical records, and explicit production
  readiness checks. Its codebase is Next.js based, so direct code transfer was
  not appropriate.
- Hermes and Hindsight: no repository implementation was available in this audit
  context. ChakriFit remains independent of both.
