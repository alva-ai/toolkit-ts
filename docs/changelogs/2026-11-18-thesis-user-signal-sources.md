# feat(cli): thesis sources get|set

Primary design: alva-backend `docs/changelogs/2026-11-18-thesis-user-signal-sources.md`
(G4, G5); API: alva-ai/alva-gateway#1586 (`GET/PATCH /api/v2/theses/{thesisId}/sources`,
`GET /api/v2/me/thesis-sources`).

## Behavior

- `alva thesis sources get [--id <id>]`: where a Thesis's research looks,
  `{alva, mine, alvaX: {accounts, followed}, mySources}`. Without `--id`, the
  caller's last saved setting.
- `alva thesis sources set --id <id> [--alva <x,news,filings,media|none>]
[--mine <x|none>]`: a merge patch; an absent flag keeps its value, `none`
  turns that list off. The backend refuses a result that reads nothing.
- `alva` (Alva's channels) and `mine` (kinds of the user's own sources, X
  today) are separate lists; `mine`'s X is the accounts the user follows or
  added in Alva, not Alva's X channel.
- SDK: `theses.sources`, `theses.lastSources`, `theses.updateSources`.

## Scope

- The owner decided on 2026-12-04 not to ship `alva x sources`
  (list/add/remove/search/sync) for now: adding accounts and syncing X
  follows happen in the Alva app. The REST routes exist if it is wanted later.

## Contract

- `openapi/alva-platform-v2.json` gains only the two sources routes and
  their five schemas from alva-gateway main (81776f83), not a full sync: the
  full document also tightens unrelated public types (`RebalanceProposal`,
  `WatchpointCondition`), which belongs in its own change.
- `thesis create` does not carry `sources`: a Thesis created by the CLI
  reads the default (every Alva channel, none of mine), not the last choice.

## Release

- Before the CLI reaches PRD, the PRD gateway must serve the sources routes
  and the PRD backend must include alva-backend#4146: an older backend
  ignores `update_mask`, so `set` with only `--alva` or `--mine` would
  replace the whole setting.

## Verification

- `npm test` (1424), `npm run typecheck`, `npm run lint`,
  `npm run format:check`.
