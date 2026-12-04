# feat(cli): `alva data-skills discover`, endpoint discovery in one command

## 1. Background and Current State

- Arrays selects endpoints for a data need at `POST /api/v1/alva/endpoint-docs`
  (arrays-core #1458, on PRD). It needs the user's Arrays JWT, which only the
  Jagent runtime can read (`secret-manager`).
- The Alva skill (v1.47.0) tells the agent to call it through a ~40-line
  `alva run --code '…'` script. In PRD test turns (gpt-6.2-sol, 2026-12-04)
  the agent read that section and still browsed `alva data-skills list` →
  `summary` → `endpoint` instead.
- toolkit-ts #238 (a client-side keyword ranker) was closed in favour of the
  Arrays endpoint.

## 2. Behavior

- D1 — `alva data-skills discover <query> [--context <text>] [--json]`.
  The query and context are trimmed; an empty context is not sent, an empty
  query is refused before any request.
- D2 — It runs a fixed script through `POST /api/v2/runs` that reads
  `ARRAYS_JWT` and posts `{query, context?}` to
  `https://data-tools.prd.arrays.org/api/v1/alva/endpoint-docs` (the origin
  the skill uses). The JWT never leaves the runtime; no Alva credits.
- D3 — A run that fails with `Arrays HTTP 401` calls
  `POST /api/v2/me/data-skills-token/refresh` once and reruns. Any other
  failure, or a second 401, is an error naming the run's error.
- D4 — The response is checked as in the skill: `MATCH` (also when
  `result_type` is omitted and documents are present) needs at least one
  document, each with `skill`, `endpoint` = `<skill>/<file>`, non-empty
  `content`, and the rules of its skill; the other results carry no
  documents. Anything else is `Unexpected endpoint-docs response`. Only the
  rules of skills the documents belong to are returned.
- D5 — Readable output: `MATCH: <endpoints>`, then each endpoint document and
  each skill's shared rules. A non-match prints the result and the next step
  (confirm with `list`/`summary`). `--json` prints
  `{result, endpoints:[{endpoint,content}], skills:[{skill,content}]}`.
- D6 — Same path in the terminal and embedded catalogs; help, agent help and
  the top-level command list name it.

## 3. Verification

- `npm test` 1437/1437, typecheck, eslint, prettier.
- PRD (built CLI, test account): "NVDA insider sales over the last 90 days"
  → MATCH `equity-ownership-and-flow/insider-transactions` in 2.7 s;
  "VIX latest level" → MATCH `macro-and-economics/macro-index-real-time` in
  2.0 s; "weather forecast for Paris tomorrow" → NO_MATCH.

## 4. Follow-up

- Release the CLI, then point the Alva skill's discovery section at the
  command instead of the inline script (shrinks `data-skills.md` by ~3k
  characters).
