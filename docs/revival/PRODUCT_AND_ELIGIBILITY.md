# Product Scope and Eligibility Engine

## Launch scope

The controlled pilot is a free, mobile-first Teletalk government-jobs product:

- Public active-job browsing, search, deadline display, official PDF access, and
  job-specific SEO.
- Optional account creation for a qualification profile, saved jobs, and matches.
- Deterministic, explainable matching against extracted requirements.
- Admin-only sync and re-parse controls with operational status.

Bangla and English UI remain available. Bangla titles and organization names are
shown when the source provides them.

## Matching states

| State                      | Meaning                                                                                                                        |
| -------------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| `eligible`                 | Every known mandatory structured requirement is met and extraction confidence is acceptable.                                   |
| `potentially_eligible`     | Known mandatory requirements appear satisfied, but extraction is partial or confidence is low.                                 |
| `needs_verification`       | No confirmed disqualifier, but profile or circular information is missing or an unstructured condition requires manual review. |
| `not_eligible`             | At least one mandatory requirement is definitively unmet.                                                                      |
| `insufficient_information` | There is too little structured information to assess the role safely.                                                          |

Preferences remain preferences. Preferred skills never become a hard
disqualifier unless ingestion marks them as mandatory.

## Explainability

Every evaluation stores:

- Requirement key and label.
- Requirement status.
- User-facing detail.
- Supporting circular text where available.
- Positive, negative, missing, verification, and assumption groups.

Age is calculated from date of birth against the explicit circular cutoff when a
parseable date is available. Otherwise the current date is used and an assumption
is recorded.

## Accuracy constraints

- The engine is guidance, not an official recruitment decision.
- Missing information is never treated as satisfaction.
- LLMs extract circular requirements during ingestion; they do not decide each
  user-job match at runtime.
- Real circular accuracy targets have not yet been measured. No claim of 98%
  deadline accuracy, 95% extraction accuracy, or under-2% false-positive
  eligibility is made.
