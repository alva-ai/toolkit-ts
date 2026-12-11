# feat(thesis): attach monitors to a Thesis from the CLI

Local record. Primary record: alva-backend
`docs/changelogs/2026-12-10-thesis-automation-attach.md`. Gateway record:
alva-gateway `docs/changelogs/2026-12-10-thesis-automations-route.md`.

## 1. Background

The Thesis trader builds its monitors with `alva deploy` (standalone
cronjobs) and `alva release feed` (automations). The new `/api/v2`
routes attach them to the Thesis, so they end and return with it (archive
pauses them, unarchive resumes them).

## 2. Behavior

- **B1** `alva thesis automations list --id <thesis-id> [--first]
[--cursor]` prints `{items, nextPageToken}`, oldest first.
- **B2** `alva thesis automations attach|detach --id <thesis-id>
(--automation <id> | --cronjob <id>)`. Attach prints the attachment;
  detach prints `{ok: true}`. Exactly one target, or a usage error before
  any request.
- **B4** The help names the pause rule: archive, or Trader pause/delete,
  pauses running targets (THESIS_ARCHIVED, TRADER_PAUSED); they run again
  only when the Thesis is unarchived and its Trader, if any, is running. A
  target another Thesis holds is CONFLICT.
- **B3** The commands share one path in the terminal and embedded
  catalogs (AGENTS.md). ALPI's alva tool gets them only from a dispatch
  built from this toolkit line. As of 2026-12-10, ALPI (pi 1.0.47) loads
  toolkit-dispatch 1.1.13, which is toolkit v0.39.0, so it does not have
  them yet.

## 3. Decisions

- **D1** Resource-shaped subcommands (`thesis automations attach`), as
  AGENTS.md asks.
- **D2** `openapi/alva-platform-v2.json` is synced from the gateway branch.
  It equalled gateway main before the sync, so the only diff is the new
  routes.

## 4. Implementation

`src/resources/theses.ts` (listAutomations, attachAutomation,
detachAutomation); both command catalogs; `dispatch.ts` and its help;
`agentHelp.ts`; README; the regenerated contract types.

## 5. Verification

Run on 2026-12-10:

- `npx tsc --noEmit`: clean.
- `npx vitest run`: 1510 passed, 2 skipped.
- `npx eslint .`: clean.
- `npx prettier --check .`: clean.

`test/cli/theses.test.ts` covers B1 and B2. The embedded inventory guard
now counts 156 leaves and names the three new ones.

## 6. Release

After the gateway deploys, follow AGENTS.md: publish the npm CLI, then
update the Toolkit submodule and Dispatch version in sdk-monorepo so ALPI
picks it up.
