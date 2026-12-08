# docs(thesis): agent help for research Theses

Primary record: alva-backend `docs/changelogs/2026-12-08-research-thesis.md`
(checklist step 10). Gateway local record: alva-gateway
`docs/changelogs/2026-12-08-research-thesis.md`.

## 1. Background and Current State

The agent help (`src/cli/agentHelp.ts`) and `alva thesis --help`
(`src/cli/dispatch.ts`) say `--track-return false` turns the return off for
good and is accepted only while the switch is UNSET.

## 2. Problem Model and End-to-End Behavior

Behind Backend's research switch, a Thesis whose return is off is a research
Thesis: it records no direction and its Signals take stance NONE; an Update
with `--track-return true` turns its return on, starting at that Update; a
tracked Thesis cannot be turned off. `asset-candidates` returns
`returnPreview.research`. The help says so, and keeps the old rule for
environments where research Theses are not enabled. No flag or request shape
changes: `--track-return` already sends `trackReturn`.

## 3. Research, Findings, and Architecture Decision

Help text only. The vendored contract (`openapi/alva-platform-v2.json`) is not
re-synced here: the CLI passes `returnPreview` through as JSON, and a sync
would carry unrelated gateway changes; the next contract sync picks up
`research` and `NONE`.

## 4–6

See the primary record.

## 7. Outcome and Evidence

- 2026-12-08: `npx vitest run test/cli` (854 passed, 2 skipped), `npm run lint`,
  `npx prettier --check` on the changed files, `npx tsc --noEmit`: clean.
- Review (alva-bot01, P2): the preview's `stances` are suggestions; `research`
  says that publishing without `--track-return` stores them UNKNOWN, and only
  where research Theses are enabled. Agent and terminal help say so.
  `npx vitest run` (1446 passed, 2 skipped), prettier, eslint, tsc: clean.

## 8. Remaining Work

Ship in the next toolkit release, after the gateway deploys `research` (the
release chain is in the primary record, rollout).
