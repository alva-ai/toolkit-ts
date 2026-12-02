# feat(cli): the user source pool and a Thesis's "my sources"

Local record. Primary design: alva-backend
`docs/changelogs/2026-11-18-thesis-user-signal-sources.md`
(alva-ai/alva-backend#3783, section 4, checklist step 12). REST:
alva-ai/alva-gateway#1586.

## Behavior

- `alva x sources list [--limit 1-200] [--cursor]`, `summary`,
  `search --query <handle|x.com link|name>`,
  `add --handle <h> | --x-account-id <id>` and `sync` over
  `/api/v2/me/signal-sources`. A handle is looked up only with the user's
  connected X; `add --handle` without it asks to connect X (owner,
  2026-12-02).
- `alva thesis my-sources get --id <id>` and
  `set --id <id> --enabled true|false` over
  `/api/v2/theses/{thesisId}/my-sources`.
- Same paths in the terminal and embedded catalogs (the embedded inventory
  grows from 143 to 150 leaves); help in both `x` and `thesis`, with the
  agent rule: search first, confirm matches with the user, say accounts are
  screened and reviewed.
- `openapi/alva-platform-v2.json` and `src/generated/platform-v2.ts` are
  synced from the #1586 branch, which also brings the Signal fields
  (`name`, `clip`, `quoteSpeaker`, `source.openUrl`, `source.publisher`)
  main gained since the last sync; one fixture is updated for them.

## Release

Release after the backend and gateway are deployed: npm, then the
sdk-monorepo Toolkit submodule and Dispatch (STG on main, PRD on tag), then
the skill (alva-ai/skills).

## Verification

`npm test` (1316 passed), `npm run lint`, `npm run format:check`,
`npx tsc --noEmit -p .`.
