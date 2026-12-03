# fix(data-skills): sync endpoint metadata with Arrays; default to the arrays.org domain

## 1. Background and Current State

- `src/resources/skillEndpoints.ts` holds the method/path of every Arrays data
  endpoint. `alva data-skills summary` returns it as `endpoint_metadata` and
  `metadata.endpoint_count`, `alva data-skills endpoint` as `metadata`, and the
  CLI prints `[N endpoints]` and the endpoint table from it.
- `.github/workflows/audit-skill-registry.yml` compares the table with the
  live registry every day at 04:00 UTC and pushes a fixed table to
  `audit/skill-registry-drift`. Opening the PR fails
  (`GitHub Actions is not permitted to create or approve pull requests`), so
  the run has failed every day and the fix never reached main.
- `DEFAULT_ARRAYS_BASE_URL` is `https://data-tools.prd.space.id`; the Alva
  skill and the Arrays docs use `https://data-tools.prd.arrays.org`, the same
  service under its public domain.

## 2. Problem Model and End-to-End Behavior

The table has one row per endpoint document (`?endpoint=<file>`), not per
HTTP route: `equity-events/event-transcripts`, for example, documents both
`GET /api/v1/stocks/event-transcripts` and `.../{event_id}` and keeps one row
(the list route), and `endpoint_count` counts documents. On 2026-12-03 the
table had 119 rows against the registry's 130 endpoint documents:

- B1 — 11 published endpoints had no row, so `endpoint_metadata` and the
  printed counts left them out: `crypto-futures-data/hyperliquid-perp-funding-rate`,
  `equity-events/event-transcripts`, `equity-fundamentals/sec-filings`,
  `macro-and-economics/macro-index-symbol-list`, `news/tv-news`,
  `news/news-source-links`, `podcast-transcripts/{podcast-shows,
podcast-transcripts, youtube-videos, youtube-video}` and
  `social-feeds/x-live-search`. They are appended as the audit resolves them.
- B2 — `equity-fundamentals/company-kpi` returns `NOT_FOUND`; its row is removed.
- B3 — `crypto-analytics-passthrough` has no endpoint table (its documents are
  `passthrough-contract`, `discovery-and-endpoints` and
  `normalized-endpoint-mapping`), so the audit never lists it and the skill
  showed 0 endpoints. One row maps `passthrough-contract` to its only
  endpoint, `GET /api/v1/crypto/analytics/query`. That document has no
  `GET /api/v1/...` line, so when an endpoint document declares no route the
  audit now checks the row against the skill summary: the endpoints-table row
  naming the file, else the routes under its `## Endpoint` heading. Anything
  other than exactly one route is reported (`NO_ROUTE` / `AMBIGUOUS_ROUTE`)
  and never rewritten. Table rows count only inside an endpoints table
  (`| Method | Path | File |`), keep their method, and the same rule resolves
  a missing row whose document declares no route.
- B5a — The audit skips only rows that name another API (`polymarket:/…`) and
  the `{sub}` alias row; parameterized routes such as
  `/api/v1/other/youtube/videos/{video_id}` are now checked.
- B4 — `DEFAULT_ARRAYS_BASE_URL`, both help texts and the audit script default
  to `https://data-tools.prd.arrays.org`. `--arrays-endpoint` and
  `ARRAYS_ENDPOINT` still take precedence.

## 3. Verification

- `ARRAYS_ENDPOINT=https://data-tools.prd.arrays.org node scripts/audit-skill-registry.mjs`:
  130 rows across 20 skills, `in sync`, exit 0.
- `npm run typecheck`, `npm run lint`, `npm run format:check`, `npm test`.

- B5 — The table test checks named mappings instead of a fixed total, so a
  later audit fix PR that only rewrites the table does not fail CI.
- B6 — JAgent's proxy bypass list (`JAGENT_HTTP_PROXY_BYPASS_HOSTS` in
  infra-gitops `alva-ai-{stg,prd}/jagent/kustomization.yaml`) names only
  `data-tools.prd.space.id`; `ARRAYS_JWT` is already bound to
  `data-tools.prd.arrays.org`. Requests to the new default still work but go
  through the regional proxy until the bypass list adds the domain; that
  change ships in infra-gitops before this Toolkit version reaches Dispatch.

## 4. Not changed

- The audit workflow still cannot open its PR. Either a repository admin
  allows GitHub Actions to create pull requests, or the workflow uses a bot
  token; until then, drift shows up as a failed run and a pushed
  `audit/skill-registry-drift` branch.
- `legacy/browser-0.36.global.js` is a frozen build and keeps the old domain.
