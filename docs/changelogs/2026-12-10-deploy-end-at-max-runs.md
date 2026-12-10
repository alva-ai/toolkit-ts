# 0.39 line: deploy create and automation create take --end-at and --max-runs

Backport of main's toolkit-ts#253, so the flags behave the same on both
lines.

## Behavior

- **B1** `alva deploy create --end-at <RFC 3339> --max-runs <n>` sends
  `end_at` (normalized to UTC) and `max_runs` to `POST /api/v1/deploy/cronjob`,
  which already accepts them. Same validation as main: `--end-at` takes an
  RFC 3339 time with a timezone (`src/cli/timeFlags.ts`, copied from main);
  `--max-runs` takes an integer from 1 to 2147483647. Anything else is a
  usage error before any request.
- **B2** The agent `alva automation create` passes both flags to the producer
  it creates.
- **B3** `deploy update` does not take them, as on main.
- **B4** Output stays this line's: `deploy create` returns the v1 cronjob
  (`id` a number, `end_at`, `max_runs`) and agent `automation create` returns
  `{automation, producer}` with that producer; main returns v2 (`id`
  `cronjob_0…`, `endsAt`, `maxRuns`). This is the existing difference of the
  whole deploy and automation family on the two lines, kept on purpose:
  ALPI's current prompts read this line's output. A prompt that passes the
  returned id on to the next command works on both.

## Verification

`tsc`, `eslint`, `vitest`. New tests: `dispatches deploy create with
--end-at and --max-runs`, the usage-error cases, and `passes automation
create --end-at and --max-runs to the producer`.
