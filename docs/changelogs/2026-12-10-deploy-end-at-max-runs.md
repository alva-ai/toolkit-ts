# deploy create and automation create take --end-at and --max-runs

## Problem

The backend stops a cronjob at `end_at` or after `max_runs` runs (run
admission refuses the run and the cronjob completes), and the gateway's
`POST /api/v2/me/cronjobs` accepts `endsAt` and `maxRuns`. The CLI could not
set them, so an agent that wants a time-boxed monitor had to remember to
pause it later.

## Behavior

- **B1** `alva deploy create --end-at <RFC 3339> --max-runs <n>` sends
  `endsAt` (normalized to UTC) and `maxRuns`. Both are optional. `--end-at`
  takes an RFC 3339 time with a timezone; `--max-runs` takes an integer from
  1 to 2147483647. Anything else is a usage error before any request.
- **B2** The embedded `alva automation create` passes both flags to the
  producer it creates, and its help names them.
- **B3** `deploy update` does not take them: the update API has no such
  fields. That needs backend and gateway work first.

## Verification

`tsc`, `eslint`, `vitest` (1514 passed, 2 skipped). New tests:
`dispatches deploy create with --end-at and --max-runs`, the
usage-error cases, and `passes automation create --end-at and --max-runs to
the producer`.
