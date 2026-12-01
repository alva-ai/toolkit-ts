# feat(cli): agent commands on /api/v2, and keyless mode on a run's loopback route

Local record for toolkit-ts. Primary record: alva-backend
`docs/changelogs/2026-12-01-agent-key-cutover.md`, checklist step 10 (D4
revised, D11, D15, B12; "Algorithms → Toolkit keyless mode"; the section 4
table "Legacy doors still used by agents"). It targets Toolkit 1.1: 1.0.0
stable is published first, from the current beta content (human decision),
and this change merges only after that. The release itself is a later step.

Contract: alva-gateway `pkg/v2/api/openapi/openapi.json` at `5b05c02a`,
vendored byte for byte. Against the previous copy it adds
`GET /me/secrets/{secretId}/value` (`SecretValue`, alva-gateway#1577) and
`POST /session-tokens`, which Toolkit does not call.

## Change in this repository

| Command                           | Before                                       | After                                                                                                                        |
| --------------------------------- | -------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| `steward decide`                  | GraphQL `/query`                             | `POST /api/v2/steward/deliveries/{id}/decision`                                                                              |
| `steward forward`                 | GraphQL `/query`                             | `POST /api/v2/steward/deliveries/{id}/forward`                                                                               |
| `steward send`                    | GraphQL `/query`                             | `POST /api/v2/steward/messages`                                                                                              |
| `steward send --digest-run-id`    | GraphQL `/query`                             | `POST /api/v2/steward/digests/{id}/publish`                                                                                  |
| `steward pending`                 | GraphQL `/query`                             | `GET /api/v2/steward/held-deliveries` (every page)                                                                           |
| `steward pending --digest-run-id` | GraphQL `/query`                             | `GET /api/v2/steward/digests/{id}/pending-deliveries` (every page)                                                           |
| `steward briefed`                 | GraphQL `/query`                             | `POST /api/v2/steward/briefings`                                                                                             |
| `steward status`                  | GraphQL `/query`                             | `GET /api/v2/steward/digests/{id}`                                                                                           |
| `secrets get`                     | `GET /api/v1/secrets/{name}`                 | `GET /api/v2/me/secrets`, then `GET /api/v2/me/secrets/{secretId}/value`; `/api/v1` only after 403 `CREDENTIAL_NOT_ACCEPTED` |
| `alert group list`                | `GET /api/v1/channel/group-subscriptions`    | `GET /api/v2/me/origin-session`, then `GET /api/v2/sessions/{sessionId}/group-chat`                                          |
| `alert group enable`              | `POST /api/v1/channel/group-subscriptions`   | `GET /api/v2/me/origin-session`, then `POST /api/v2/sessions/{sessionId}/group-subscriptions`                                |
| `alert group disable`             | `DELETE /api/v1/channel/group-subscriptions` | `GET /api/v2/me/origin-session`, then `DELETE /api/v2/sessions/{sessionId}/group-subscriptions/{automationId}`               |

Also:

- **Keyless mode.** `AlvaClient.brokered` is true when no credential is
  configured (no API key, PBSV or viewer token) and the base URL's host is
  `127.0.0.1` or `localhost`. The client then sends no credential header and
  `_requireAuth` passes; the run's route attaches the execution token. Any
  other base URL without a key keeps `UNAUTHENTICATED` before sending.
- **Web origin.** Today the origin of links is derived from the base URL
  (`webOriginFromApiBase`), which gives `https://alva.ai` for a loopback
  route even on STG. Now `client.webOrigin` is used for every printed link
  (`playbooks` output and the v1 Playbook discovery), resolved as D4 says.
- **SDK.** Added `client.steward`, `secrets.value` and `secrets.getByName`,
  `channelGroupSubscriptions.groupChat`, `subscribe` and `unsubscribe`, and
  `user.originSession`, and the type `StewardV2Resource` (the v2 steward
  class). `client.v1.steward` and `client.v1.channelGroupSubscriptions` stay,
  marked `@deprecated`, and `StewardResource` still names the GraphQL class.
  The package's export surface is a superset of main's.
- **Keyless fail-fast.** In keyless mode, a `_request` call to the Alva base
  URL (an `/api/v1` or GraphQL door, `client.v1.*`) throws 403
  `CREDENTIAL_NOT_ACCEPTED` without sending: the route sends only the run's
  token, which those doors refuse. Arrays calls, which name their own base
  URL, are unaffected.

## Decisions

- **D1. Output is the `/api/v2` shape.** This follows Toolkit 1.0 (CLI JSON
  is the route's JSON; D16 IDs with a clean switch, human decision
  2026-11-19). Two container shapes stay: `briefed` prints
  `{"ok": true}`, and `pending --digest-run-id` prints a list.
  `pending --first` keeps main's check: an integer from 1 to 100, else
  `INVALID_ARGUMENT` "first must be an integer between 1 and 100". No caller
  parses the old steward output ("Steward IDs and callers" below; the public
  CHANGELOG leaves these repository details out).
- **D2. Fallback rule.** `secrets.getByName` falls back to `/api/v1` only for
  status 403 with code `CREDENTIAL_NOT_ACCEPTED`, and never in keyless mode,
  where the route sends only the run's token and `/api/v1` always refuses.
  - 404 (reserved or unknown), 403 `INSUFFICIENT_PERMISSION`, 401 and 5xx are
    thrown.
  - If the `/api/v1` read fails too, the original `/api/v2` error is thrown.
  - A name missing from the list is `NOT_FOUND` and reads no value.
  - Both paths print the `/api/v2` `Secret` with its `value`; the 0.x fields
    `name`, `value`, `createdAt` and `updatedAt` stay.
- **D3. Keyless mode also selects `/api/v2` for public reads.** `fs read`,
  `playbooks` and `skillhub` used `/api/v1` when there was no API key. That
  door refuses execution tokens, so a brokered client counts as
  credentialed (`hasV2Credential`).
- **D4. Web origin, as sandbox-agent-ts resolves its own links (corrected).**
  The first version accepted any http(s) `ALVA_WEB_ORIGIN`. But nothing sets
  that variable, so once the sandbox route ships, STG sandboxes would have
  linked to `https://alva.ai`. It now follows `src/mcp.ts resolveWebOrigin`
  in sandbox-agent-ts:
  - `ALVA_WEB_ORIGIN` (SDK `webOrigin`) counts only as an https origin on an
    Alva web host (`alva.ai`, `www.alva.ai`, `alva.xyz`, `stg.alva.ai`,
    `stg.alva.xyz`), with no port, credentials, path, query or fragment;
  - otherwise, on a loopback base URL, `ALVA_ENV` (SDK `alvaEnv`), which
    sandboxes set, picks it: `prd` is `https://alva.ai`, `stg` is
    `https://stg.alva.xyz`;
  - otherwise it is derived from the base URL, as before.
- **D5. The server maps the group's session (rework).**
  - The client already sends `ALVA_SESSION_ID` as
    `X-Alva-Origin-Session-Id` on every authenticated request.
  - `GET /api/v2/me/origin-session` turns it into the Session ID (alva-gateway
    `pkg/v2/api/channel/sessions.go`). It resolves only the caller's own
    session; a group session belongs to the group's runtime user, the
    identity a group sandbox runs as.
  - No ID is built on the client.
  - `--automation-ids` takes one Automation ID. A numeric value is refused
    with a usage error before any request.
- **D6. Semver (rework).** `client.v1.steward` and
  `client.v1.channelGroupSubscriptions` are kept and deprecated rather than
  removed, and the exported `StewardResource` class stays the GraphQL one.
  No code outside this repository uses them:
  - sdk-monorepo, sandbox-agent-ts and alva-backend `origin/main` show no
    such use; sdk-monorepo's `@alva-ai/toolkit` references are browser
    bundle tags and docs;
  - but the package is public, so they stay until the next major version.

## Steward IDs and callers (rework investigation, 2026-12-01)

Question: once Dispatch vendors 1.1, can a steward run pass `alva steward`
the IDs it receives, or parse fields such as `requestId`?

- **Alerts never reach the steward Agent's Inbox now.** Read in alva-backend
  `df8d0048d`:
  - `steward_routing.go` gives every new steward delivery a Backend executor
    (`BackendExecutor(category)`). A row without one is refused: "legacy
    steward Inbox delivery is retired".
  - `StewardDelivery.StoreStewardInput`, which would append the `alert`
    envelope with its numeric `delivery_id` (`wire_steward_delivery.go`), has
    no caller.
  - The immediate and classification executors decide in Backend and use no
    CLI.
- **Daily Briefs run in Backend.** `automation/module.go` always calls
  `ConfigureDailyBrief`, so a `digest_request` (UUID `digest_run_id`) goes to
  the Backend runner. That runner reads and publishes through
  `/api/v2/steward/digests/{digestId}` with a Digest ID from
  `internal/publicid` (`steward_api.js`, `steward_digest_run.go`), not
  through the CLI.
- **The Slim Skill steward references** (sdk-monorepo
  `skills/alpi-slim-skill/references/steward*.md`, en and cn) name no
  `alva steward` command and no output field. The Agent's system prompt
  (`steward/agent_template.js`) still says "Report every decision with
  `alva steward decide`". That line is stale: no ID source reaches the Agent
  other than `alva steward pending` and `status` themselves, which now print
  `/api/v2` IDs.
- **The gateway takes only canonical D16 IDs.** `rest.DecodeID` calls
  `nodeid.DecodeType`, which accepts no numeric or UUID form.
- **Conclusion.** No current caller passes `alva steward` a numeric or UUID
  ID or reads `requestId`, so the v2 CLI does not break the steward.
  Recommended, not blocking:
  - Backend drops or rewrites the stale `alva steward decide` prompt line;
  - Backend writes D16 IDs into any new Agent-bound envelope, if it ever
    revives one;
  - Dispatch's artifact test, which asserts the 0.39 GraphQL calls, is
    rewritten in checklist step 11.

Other changed outputs:

- **`secrets get`.** The skills (`skills/alva/references/secret-manager.md`
  in the public skills repository and in sdk-monorepo) show the command and
  read no field. The Slim Skill tells agents not to call it. Fields are only
  added.
- **`alert group --automation-ids`.** sandbox-agent-ts
  `config/profiles/CHANNEL_GROUP.md:42` teaches
  `alva alert group enable --automation-ids <feed_id>`, asserted in
  `src/agent.test.ts:461`. Needed change: `<automation_id>`, the ID
  `alva alert group list` prints. The public Alva skill excludes
  `alert group` (its eval asserts it).

## Deviations from the primary record

- **`trading subscribe --execute-latest` stays on `/api/v1` (rework).**
  Backend refuses `initialOrders: FOLLOW_LATEST_SIGNAL`
  (`internal/markets/portfolio/create_subscription.go`), so moving it would
  break the command. It keeps its flags (`--source-username`,
  `--source-feed`, numeric IDs) and `client.v1.trading`. Follow-up: Backend
  accepts `FOLLOW_LATEST_SIGNAL`, then the command moves.
- **Feed notification history by owner and name stays on `/api/v1`**
  (`notification-history list-feed`, `alert history --automation
<owner/name>`). `GET /api/v2/me/notification-deliveries` requires
  `automationId`, and no v2 route resolves owner and name yet. That is
  `GET /api/v2/automations/by-name/{ownerHandle}/{name}`, built in parallel
  for the excluded `subscribe-feed`, `unsubscribe-feed` and
  `alert enable|disable --automation`. This command moves in that follow-up.
  `alert history --automation-id` is already on `/api/v2`.

## Verification

- `npm ci --ignore-scripts`: no `pre-push` hook was written into the shared
  gitdir.
- `npm run openapi:sync -- <gateway openapi.json at 5b05c02a>`;
  `cmp` with the source: identical. Then `npm run openapi:gen`.
- Baseline on `origin/main` `76f54b3`: `npx vitest run` passed 75 files, 1302
  tests.
- **RED.**
  - `test/client.test.ts`: 16 failed before `brokered` and `webOrigin`
    existed. The no-credential-header test already passed; it guards the
    transport.
  - `test/resources/secrets.test.ts`: 9 failed.
  - `test/config.test.ts`: the `ALVA_WEB_ORIGIN` test failed.
- **RED, review round 2:**
  - `test/client.test.ts`: 12 failed (allowlist and `ALVA_ENV`);
  - `test/config.test.ts`: 1 failed;
  - `test/resources/secrets.test.ts`: 3 failed (keyless fallback, rethrow);
  - the v1 fail-fast test failed.
- **GREEN after review round 2:**
  - `npm run lint`: exit 0;
  - `npm run format:check`: "All matched files use Prettier code style!";
  - `npm run typecheck`: exit 0;
  - `npm test`: 76 files, 1363 tests passed. The deprecated GraphQL steward
    and v1 group resource tests are back unchanged; the v2 steward tests
    are in `test/resources/stewardV2.test.ts`;
  - `npm run build`: exit 0. `prebuild` fetched the public design-system
    files, and no vendored file changed.
- **Mutations.** Each was caught by a failing test, then restored:
  - fall back on any 403: 1 failed;
  - fall back on any error: 4 failed;
  - a loopback host is any `http:` URL: 3 failed;
  - `_requireAuth` ignores `brokered`: 3 failed;
  - `brokered` ignores a configured key: 1 failed;
  - `hasV2Credential` ignores `brokered`: 1 failed;
  - `alert group` uses `ALVA_SESSION_ID` instead of
    `GET /me/origin-session`: 3 failed;
  - the web-origin host allowlist removed: 1 failed;
  - http accepted for the web origin: 1 failed;
  - `ALVA_ENV` used on any base URL: 1 failed;
  - the keyless no-fallback rule removed: 1 failed;
  - the `/api/v1` fallback error thrown instead of the original: 2 failed;
  - the v1 fail-fast removed: 1 failed;
  - the fail-fast also blocks Arrays calls: 1 failed;
  - the `--first` range check removed: 1 failed;
  - the last held page sets the window: 2 failed.
- **Type export.** A one-off `tsc --noEmit --strict` over a file that imports
  the package root checked two things: `StewardV2Resource` names
  `client.steward`, and `StewardResource` still names `client.v1.steward`
  (assigning `client.steward` to it is a type error).
- **Built CLI.** `node dist/cli.js secrets get --name KEY` ran against a local
  echo server, with no key and an empty `XDG_CONFIG_HOME`:
  - with `ALVA_ENDPOINT=http://127.0.0.1:<port>/run-route` it sent
    `GET /run-route/api/v2/me/secrets?pageSize=200` and
    `GET /run-route/api/v2/me/secrets/secret_0k1/value`, both with no
    credential header, and printed the Secret with its value;
  - with `ALVA_ENDPOINT=http://127.0.0.2:9` it printed `UNAUTHENTICATED` and
    exited 1, sending nothing.
- **Steward tests** run end to end through the fake `/api/v2` server
  (`test/fakeV2.ts`), which also refuses bodies the contract refuses.
- **Not run:** the STG E2E of the primary record (Stage 2a:
  `alva secrets get` inside a run, and `alva alert group list` in a group
  sandbox to confirm `GET /me/origin-session` resolves its session). It
  needs the Backend platform token and the sandbox route deployed.

## Remaining work

- Follow-up PR: once the gateway's by-name lookup and remove-every-binding
  routes land, move `subscribe-feed`, `unsubscribe-feed`,
  `alert enable|disable --automation` and the owner/name notification history.
- Backend accepts `FOLLOW_LATEST_SIGNAL`, then `trading subscribe
--execute-latest` moves to `/api/v2`.
- sandbox-agent-ts: `CHANNEL_GROUP.md` says `<automation_id>` (above).
- Backend: drop or rewrite the stale `alva steward decide` prompt line.
- Merge order: merge only after Toolkit 1.0.0 stable is published.
- Release order: release Toolkit only after alva-gateway#1577 (the value
  route) is live where it is used. A gateway without the route answers 404,
  which does not fall back, so `secrets get` would fail for API keys too.
- Toolkit 1.1 release, then sdk-monorepo Dispatch (checklist step 11), whose
  artifact test is rewritten for `/api/v2`.
- Next major version: remove `client.v1.steward` and
  `client.v1.channelGroupSubscriptions`.
