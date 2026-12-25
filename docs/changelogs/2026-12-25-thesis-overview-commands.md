# feat(cli): read and refresh a Thesis's Overview

Primary record. Local record in alva-ai/skills:
`docs/changelogs/2026-12-25-thesis-overview-refresh.md`. Tracking issue: alva-ai/alva-backend#4577.

## 1. Background and current state

`GET /api/v2/theses/{thesisId}/overview` and `POST .../overview/refresh` are live
(alva-ai/alva-backend#4160, alva-ai/alva-gateway#1613), and their types are in the vendored
contract. No CLI command or SDK method calls either, and the Alva skill names neither, so
neither a user nor an agent can refresh an Overview.

## 2. Behavior

- **B1** `alva thesis overview get --id <id>` prints the Overview and its newest refresh.
- **B2** `alva thesis overview refresh --id <id> [--request-id <uuid>]` starts a refresh and
  returns at once. The request ID is the `Idempotency-Key`, generated when omitted.
  Repeating the command with the same ID returns that refresh's current state and starts
  nothing, so that is how a refresh is followed; the new content is read with B1, whose
  `refresh` is the Thesis's newest one and can be another reader's.
- **B3** An agent reads the Overview for a question about it, and refreshes it only when the
  user asks, without a second confirmation, saying that it costs credits.
- **F1** A refusal (`THESIS_OVERVIEW_REFRESH_BUSY`, `THESIS_OVERVIEW_REFRESH_UNAVAILABLE`,
  `INSUFFICIENT_CREDITS`; 409) is reported with its reason and not retried.

Not in scope: web and app entry points, automatic refresh (alva-ai/alva-backend#4159), and any
backend or gateway change.

## 3. Decisions

- **D1** `overview get|refresh`, not `overview-refresh`: AGENTS.md asks for resource-shaped
  subcommands, the same path in both catalogs.
- **D2** `refresh` does not wait. A run can take minutes, and repeating the request shows its state.
- **D3** `--request-id` is optional, unlike `create`: the client keys every write itself. The
  flag exists so that a lost answer can be retried without a second charge.

## 4. Implementation

`ThesesResource.overview()` and `refreshOverview()`; the two routes in both command catalogs;
one `overview` case in the shared dispatcher; help for the terminal and agent profiles; README.
The embedded inventory goes from 170 to 172 leaves.

## 5. Verification plan

Request, key, refusal and output tests in both runtimes; typecheck, lint, format, full tests and
build. STG acceptance is listed in the tracking issue.

## 6. Human decisions and rollout

Confirmed by Yumin Xia on 2026-12-25: no second confirmation before an agent refreshes; `refresh`
returns at once; a self-installed CLI or skill may offer the command before Alva's own PRD does.

Release this CLI, then the skill version that pins it, to STG in the week of 2026-12-21. Promote
both to PRD with the release in the week of 2026-12-28.

## 7. Outcome and evidence

- `npm run typecheck`, `npm run lint`, `npm run format:check`, `npm test`, `npm run build`: ok;
  83 test files, 1560 passed, 2 skipped.
- Codex review, session `4872d208-87fc-4231-8a24-daac61868744` (child of
  `ef87ab33-1eaa-40d8-b853-90a738c295ac`, same VM). Round 1 on `993e3c14` (skills `ca8b9b4a`),
  changes requested, all accepted and fixed:
  - R1 (high): polling `overview get` could report another reader's outcome and charge as the
    caller's. Follow the refresh by its request ID instead; replay test added.
  - R2 (medium): a BUSY refusal does not say who pays. The skill no longer infers it.
  - R3 (low): a group guest can read but not refresh. Texts say signed-in reader.

- Skill checks on `e6f028d8`: doc eval ok; mutation smoke 264/264, run in shards.
- Round 2: both agents accept toolkit-ts `c9d2e6cf` and skills `e6f028d8`; later commits change
  only this record.

## 8. Remaining work

- STG and PRD releases, and the STG acceptance (first real refresh, actual cost).
