# ChakriFit

ChakriFit is a private resume-to-eligibility workspace for Bangladesh
government job circulars. Candidates upload a resume, review extracted profile
fields, and compare their education, age, experience, and skills with jobs
ingested from the official Teletalk Alljobs API.

The free launch includes matching, deterministic explanations, job browsing,
saved jobs, official circular links, account controls, and a scheduled crawler.
Managed application submission remains behind disabled feature flags.

## Stack

- TanStack Start, TanStack Query, React 19, Vite, Tailwind CSS
- Supabase Auth, Postgres, Row Level Security, Storage, and Edge Functions
- PDF.js and Mammoth for open-source browser text extraction
- Built-in TypeScript rules for free resume and circular parsing
- Firecrawl as an optional fallback for scanned circular PDFs
- Landmark and Mistral as optional paid providers, disabled by default
- Nitro for production server builds

## Local Development

Use Node.js 22 or newer and npm.

```bash
npm ci
copy .env.example .env
npm run dev
```

Fill `.env` with your own Supabase project. No paid extraction keys are required
for the free launch. Add `FIRECRAWL_API_KEY` only if you want OCR fallback for
scanned circular PDFs. The application starts at `http://localhost:5173` unless
`PORT` is set.

Apply database migrations before testing authenticated features:

```bash
supabase link --project-ref <your-project-ref>
supabase db push
```

Enable email/password authentication in Supabase. Google sign-in stays hidden
until `VITE_GOOGLE_OAUTH_ENABLED=true` and Supabase/Google OAuth are configured.

## Verification

```bash
npm run typecheck
npm run lint
npm test
npm run build
```

`npm run check` runs all four commands. Tests cover deterministic eligibility
rules, free resume and circular parsing, Landmark request mapping, and evidence
checks.

## Project Layout

| Path                             | Purpose                                           |
| -------------------------------- | ------------------------------------------------- |
| `src/routes/`                    | TanStack file routes and pages                    |
| `src/lib/matching.ts`            | Deterministic eligibility scoring                 |
| `src/lib/resume-rules.ts`        | Free built-in resume parser                       |
| `src/lib/circular-rules.ts`      | Free built-in circular requirement parser         |
| `src/lib/pdf-text.server.ts`     | Free PDF.js embedded-text extraction              |
| `src/lib/firecrawl.server.ts`    | Optional Firecrawl scanned-PDF fallback           |
| `src/lib/landmark.ts`            | Optional Landmark field definitions and mapping   |
| `src/lib/jobs.server.ts`         | Teletalk ingestion, parsing, and job persistence  |
| `src/lib/matches.server.ts`      | Match persistence and local explanations          |
| `supabase/migrations/`           | Database, RLS, storage, and rate-limit migrations |
| `supabase/functions/crawl-jobs/` | Scheduled official circular crawler               |

Deployment, secrets, crawler scheduling, and launch checks are documented in
[DEPLOYMENT.md](./DEPLOYMENT.md). Scraping and extraction details are documented
in [SCRAPING.md](./SCRAPING.md).
