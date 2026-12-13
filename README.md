# ChakriFit

ChakriFit is a free, mobile-first job discovery and eligibility intelligence
platform for Bangladesh. The controlled pilot focuses on official Teletalk
government positions, official circular evidence, and explainable matching.

## Development

```bash
npm ci
npm run dev
```

Required public values are shown in `.env.example`. Server-only secrets must be
configured in the deployment secret manager.

## Verification

```bash
npm test
npx tsc --noEmit
npm run lint
npm run build
npm audit
```

## Release status

See `docs/revival/EXECUTION_STATUS.md`. The current branch is a controlled-pilot
candidate, not a verified public launch. Apply the new Supabase migration and run
the live extraction evaluation before deployment.
