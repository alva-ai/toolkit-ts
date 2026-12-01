# feat(cli): agent commands on /api/v2, and keyless mode on a run's loopback route

Local record for toolkit-ts. Primary record: alva-backend
`docs/changelogs/2026-12-01-agent-key-cutover.md`, checklist step 10 (D4
revised, D11, D15, B12; "Algorithms → Toolkit keyless mode"; the section 4
table "Legacy doors still used by agents"). The release (Toolkit 1.1) is a
later step and not part of this change.

Contract: alva-gateway `pkg/v2/api/openapi/openapi.json` at `5b05c02a`,
vendored byte for byte. Against the previous copy it adds
`GET /me/secrets/{secretId}/value` (`SecretValue`, alva-gateway#1577) and
`POST /session-tokens`, which Toolkit does not call.

## Change in this repository

| Command                              | Before                                       | After                                                                                                                        |
| ------------------------------------ | -------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| `steward decide`                     | GraphQL `/query`                             | `POST /api/v2/steward/deliveries/{id}/decision`                                                                              |
| `steward forward`                    | GraphQL `/query`                             | `POST /api/v2/steward/deliveries/{id}/forward`                                                                               |
| `steward send`                       | GraphQL `/query`                             | `POST /api/v2/steward/messages`                                                                                              |
| `steward send --digest-run-id`       | GraphQL `/query`                             | `POST /api/v2/steward/digests/{id}/publish`                                                                                  |
| `steward pending`                    | GraphQL `/query`                             | `GET /api/v2/steward/held-deliveries` (every page)                                                                           |
| `steward pending --digest-run-id`    | GraphQL `/query`                             | `GET /api/v2/steward/digests/{id}/pending-deliveries` (every page)                                                           |
| `steward briefed`                    | GraphQL `/query`                             | `POST /api/v2/steward/briefings`                                                                                             |
| `steward status`                     | GraphQL `/query`                             | `GET /api/v2/steward/digests/{id}`                                                                                           |
| `secrets get`                        | `GET /api/v1/secrets/{name}`                 | `GET /api/v2/me/secrets`, then `GET /api/v2/me/secrets/{secretId}/value`; `/api/v1` only after 403 `CREDENTIAL_NOT_ACCEPTED` |
| `alert group list`                   | `GET /api/v1/channel/group-subscriptions`    | `GET /api/v2/sessions/{sessionId}/group-chat`                                                                                |
| `alert group enable`                 | `POST /api/v1/channel/group-subscriptions`   | `POST /api/v2/sessions/{sessionId}/group-subscriptions`                                                                      |
| `alert group disable`                | `DELETE /api/v1/channel/group-subscriptions` | `DELETE /api/v2/sessions/{sessionId}/group-subscriptions/{automationId}`                                                     |
| `trading subscribe --execute-latest` | `POST /api/v1/trading/subscribe`             | `POST /api/v2/broker-accounts/{accountId}/trade-subscriptions`, `initialOrders: FOLLOW_LATEST_SIGNAL`                        |

Also:

- **Keyless mode.** `AlvaClient.brokered` is true when no credential is
  configured (no API key, PBSV or viewer token) and the base URL's host is
  `127.0.0.1` or `localhost`. The client then sends no credential header and
  `_requireAuth` passes; the run's route attaches the execution token. Any
  other base URL without a key keeps `UNAUTHENTICATED` before sending.
- **Web origin.** Today the origin of links is derived from the base URL
  (`webOriginFromApiBase`), which gives `https://alva.ai` for a loopback
  route even on STG. `ALVA_WEB_ORIGIN` (SDK `webOrigin`) now sets it, and
  `client.webOrigin` is used for every printed link (`playbooks` output and
  the v1 Playbook discovery).
- SDK: `client.steward`, `secrets.value` and `secrets.getByName`, and
  `channelGroupSubscriptions.groupChat`, `subscribe` and `unsubscribe`.
  `client.v1.steward`, `client.v1.channelGroupSubscriptions` and
  `client.v1.trading` are removed: `client.v1` holds methods "until their
  /api/v2 route exists" (`src/v1/index.ts`).

## Decisions

- **D1. Output is the `/api/v2` shape.** This follows Toolkit 1.0 (CLI JSON
  is the route's JSON; D16 IDs with a clean switch, human decision
  2026-11-19). The IDs must change anyway: the routes take
  `steward_delivery_0…` and `digest_0…`, not numbers and UUIDs. Two
  container shapes stay: `briefed` prints `{"ok": true}`, and `pending
--digest-run-id` prints a list. Every visible change is in CHANGELOG
  "Unreleased".
- **D2. Fallback rule.** `secrets.getByName` falls back to `/api/v1` only for
  status 403 with code `CREDENTIAL_NOT_ACCEPTED`. 404 (reserved or unknown),
  403 `INSUFFICIENT_PERMISSION`, 401 and 5xx are thrown. A name missing from
  the list is `NOT_FOUND` and reads no value. Both paths print the `/api/v2`
  `Secret` with its `value`.
- **D3. Keyless mode also selects `/api/v2` for public reads.** `fs read`,
  `playbooks` and `skillhub` used `/api/v1` when there was no API key. That
  door refuses execution tokens, so a brokered client counts as
  credentialed (`hasV2Credential`).
- **D4. `ALVA_WEB_ORIGIN` takes any http(s) URL's origin.** There is no host
  allowlist, so local-dev's `http://localhost:…` works; sandbox-agent-ts
  validates the value it sets. Anything else falls back to the derived
  origin.
- **D5. Group Session ID (bridge).** The sandbox holds the group's numeric
  origin session (`ALVA_SESSION_ID`), and the route takes a Session ID. No v2
  route resolves one from the other. `src/cli/groupSession.ts` encodes the
  number with the gateway codec (`pkg/v2/nodeid`, which alva-backend
  `internal/publicid` mirrors). It is tested with the gateway's
  `testdata/examples.txt` vectors. A `session_0…` value is used as it is.
  `--automation-ids` takes one Automation ID, as `alert group list` now
  prints it.

## Deviations from the primary record

- **Feed notification history by owner and name stays on `/api/v1`**
  (`notification-history list-feed`, `alert history --automation
<owner/name>`). `GET /api/v2/me/notification-deliveries` requires
  `automationId`, and no v2 route resolves owner and name yet. That is
  `GET /api/v2/automations/by-name/{ownerHandle}/{name}`, built in parallel
  for the excluded `subscribe-feed`, `unsubscribe-feed` and
  `alert enable|disable --automation`. This command moves in that follow-up.
  `alert history --automation-id` is already on `/api/v2`.
- **`--execute-latest` is moved, but Backend refuses it.** Backend answers
  `FOLLOW_LATEST_SIGNAL` with `INVALID_ARGUMENT` ("choose NONE";
  `internal/markets/portfolio/create_subscription.go`). Until Backend
  supports it, the flag fails, also for API-key users, who had it through
  `/api/v1`. `--source-username` and `--source-feed` are refused, with
  `--signal-source-id` named instead.
- **D5 builds an ID on the client**, which the D16 design avoids. It is a
  bridge until the sandbox passes the Session ID.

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
  - `test/cli/groupSession.test.ts`: the module did not exist.
  - `test/config.test.ts`: the `ALVA_WEB_ORIGIN` test failed.
- **GREEN, after the last change:**
  - `npm run lint`: exit 0;
  - `npm run format:check`: "All matched files use Prettier code style!";
  - `npm run typecheck`: exit 0;
  - `npm test`: 76 files, 1316 tests passed;
  - `npm run build`: exit 0. `prebuild` fetched the public design-system
    files, and no vendored file changed.
- **Mutations.** Each was caught by a failing test, then restored:
  - fall back on any 403: 1 failed;
  - fall back on any error: 4 failed;
  - a loopback host is any `http:` URL: 3 failed;
  - `_requireAuth` ignores `brokered`: 3 failed;
  - `brokered` ignores a configured key: 1 failed;
  - `hasV2Credential` ignores `brokered`: 1 failed.
- **Built CLI.** `node dist/cli.js secrets get --name KEY` ran against a local
  echo server, with no key and an empty `XDG_CONFIG_HOME`:
  - with `ALVA_ENDPOINT=http://127.0.0.1:<port>/run-route` it sent
    `GET /run-route/api/v2/me/secrets?pageSize=200` and
    `GET /run-route/api/v2/me/secrets/secret_0k1/value`, both with no
    credential header, and printed the Secret with its value;
  - with `ALVA_ENDPOINT=http://127.0.0.2:9` it printed `UNAUTHENTICATED` and
    exited 1, sending nothing.
- **Steward tests** now run end to end through the fake `/api/v2` server
  (`test/fakeV2.ts`), which also refuses bodies the contract refuses. This
  replaces the tests of the removed GraphQL client.
- **Not run:** the STG E2E of the primary record (Stage 2a: `alva secrets
get` inside a run). It needs the Backend platform token and the sandbox
  route deployed.

## Remaining work

- Follow-up PR: once the gateway's by-name lookup and remove-every-binding
  routes land, move `subscribe-feed`, `unsubscribe-feed`,
  `alert enable|disable --automation` and the owner/name notification history.
- Release order: release Toolkit only after alva-gateway#1577 (the value
  route) is live where it is used. A gateway without the route answers 404,
  which does not fall back, so `secrets get` would fail for API keys too.
- Remove `src/cli/groupSession.ts` once the sandbox passes the Session ID.
- Backend support for `FOLLOW_LATEST_SIGNAL`.
- Toolkit 1.1 release, then sdk-monorepo Dispatch (checklist step 11).
