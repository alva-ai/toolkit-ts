# feat(thesis): alva thesis create --remixed-from

Primary record: alva-backend `docs/changelogs/2026-12-07-thesis-remix.md`.

## 1. Background and Current State

`alva thesis create` posts `NewThesis` to `/api/v2/theses` (`src/cli/dispatch.ts`, `src/resources/theses.ts`); its types come from the gateway OpenAPI (`openapi:sync` / `openapi:gen`).

## 2. Problem Model and End-to-End Behavior

- B4: `--remixed-from <thesis id>` sets `remixedFromThesisId`, and the help text explains it. The gateway's errors surface unchanged.
- Compatibility: the flag is optional, and creating without it is unchanged.

## 3. Research, Findings, and Architecture Decision

The flag follows the existing create flags. The skill must not ship to an image before this release (R3).

## 4–8

See the primary record ("toolkit-ts" checklist item).

## Implementation notes and verification (2026-12-07)

- Deviation: like #235, the contract gains only `NewThesis.remixedFromThesisId`
  and the three `THESIS_REMIX_*` problem reasons instead of a full
  `openapi:sync`, which would pull unrelated gateway changes into the public
  types. No version bump: releases bump it in their own PR.
- `npm run openapi:gen` (one changed property in `src/generated/platform-v2.ts`),
  `npm test` (78 files, 1446 tests pass), `npm run lint`, `npm run typecheck`:
  all clean.

## Correction (2026-12-08)

The flag had also reached ALPI's embedded CLI (`embeddedCommandDefinitions.ts`
and its help in `agentHelp.ts`), against R4: ALPI's slim skill has no Remix
rules. Both are removed; the embedded CLI now refuses `--remixed-from`, and the
test covers that next to the terminal CLI's Remix case. `npx vitest run test/cli`
(856 tests, 854 pass, 2 skipped by runtime), eslint and `tsc --noEmit` clean.
