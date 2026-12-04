# feat(cli): agent commands on /api/v2, and keyless mode on a run's loopback route

Local record for toolkit-ts. Primary record: alva-backend
`docs/changelogs/2026-12-01-agent-key-cutover.md`, checklist step 10 (D4
revised, D11, D15, B12; "Algorithms → Toolkit keyless mode"; the section 4
table "Legacy doors still used by agents").

It targets Toolkit 1.1. Toolkit 1.0.0 stable is published first, from the
current beta content (human decision), and this change merges only after
that. The release itself is a later step.

Contract: alva-gateway `pkg/v2/api/openapi/openapi.json` at `5b05c02a`,
vendored byte for byte. Against the previous copy it adds
`GET /me/secrets/{secretId}/value` (`SecretValue`, alva-gateway#1577) and
`POST /session-tokens`, which Toolkit does not call.

## Change in this repository

| Command                           | Before                       | After                                                                                                                                                   |
| --------------------------------- | ---------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `steward decide`                  | GraphQL `/query`             | `POST /api/v2/steward/deliveries/{id}/decision`                                                                                                         |
| `steward forward`                 | GraphQL `/query`             | `POST /api/v2/steward/deliveries/{id}/forward`                                                                                                          |
| `steward send`                    | GraphQL `/query`             | `POST /api/v2/steward/messages`                                                                                                                         |
| `steward send --digest-run-id`    | GraphQL `/query`             | `POST /api/v2/steward/digests/{id}/publish`                                                                                                             |
| `steward pending`                 | GraphQL `/query`             | `GET /api/v2/steward/held-deliveries` (every page)                                                                                                      |
| `steward pending --digest-run-id` | GraphQL `/query`             | `GET /api/v2/steward/digests/{id}/pending-deliveries` (every page)                                                                                      |
| `steward briefed`                 | GraphQL `/query`             | `POST /api/v2/steward/briefings`                                                                                                                        |
| `steward status`                  | GraphQL `/query`             | `GET /api/v2/steward/digests/{id}`                                                                                                                      |
| `secrets get`                     | `GET /api/v1/secrets/{name}` | `GET /api/v2/me/secrets`, then `GET /api/v2/me/secrets/{secretId}/value`; `/api/v1` only after 403 `CREDENTIAL_NOT_ACCEPTED`, and never in keyless mode |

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
- **SDK.**
  - Added: `client.steward`, and `secrets.value` and `secrets.getByName`.
  - `client.v1.steward` stays, marked `@deprecated`, and `StewardResource`
    still names its GraphQL class.
  - `client.v1.channelGroupSubscriptions` and `client.v1.trading` are
    unchanged.
  - The package's export surface is a superset of main's: only the option
    types `StewardInboxQuery`, `StewardWriteOptions` and `SecretWithValue`
    are new.

## Decisions

- **D1. Output is the `/api/v2` shape.** This follows Toolkit 1.0 (CLI JSON
  is the route's JSON; D16 IDs with a clean switch, human decision
  2026-11-19).
  - Two container shapes stay: `briefed` prints `{"ok": true}`, and
    `pending --digest-run-id` prints a list.
  - `pending --first` keeps main's check: an integer from 1 to 100, else
    `INVALID_ARGUMENT` "first must be an integer between 1 and 100".
  - No caller parses the old steward output ("Steward IDs and callers"
    below; the public CHANGELOG leaves these repository details out).
- **D2. Fallback rule (final review).** For an API key or a session,
  `GET /me/secrets/{id}/value` answers 403 `CREDENTIAL_NOT_ACCEPTED` by
  contract, so `/api/v1` decides the outcome:
  - `secrets.getByName` falls back to `/api/v1` only for status 403 with
    code `CREDENTIAL_NOT_ACCEPTED`;
  - if the `/api/v1` read fails, its error is thrown, with the `/api/v2`
    refusal as `cause`. This keeps `API_KEY_SCOPE_DENIED` (so
    `limitedKeyHint` still adds its hint), 404, 429 and 5xx visible. An
    earlier round rethrew the `/api/v2` error instead; that was wrong;
  - there is no fallback in keyless mode, where the route sends only the
    run's token and `/api/v1` always refuses (the step 10 rule);
  - any other `/api/v2` failure is thrown as it is, and a name missing from
    the list is `NOT_FOUND`, with no value read;
  - both paths print the `/api/v2` `Secret` with its `value`; the 0.x fields
    `name`, `value`, `createdAt` and `updatedAt` stay.
- **D3. Keyless mode also selects `/api/v2` for public reads.** `fs read`,
  `playbooks` and `skillhub` used `/api/v1` when there was no API key. That
  door refuses execution tokens, so a brokered client counts as
  credentialed (`hasV2Credential`).
- **D4. Web origin, as sandbox-agent-ts resolves its own links.** It follows
  `src/mcp.ts resolveWebOrigin` there:
  - The SDK's `webOrigin` counts only as an https origin on an Alva web host
    (`alva.ai`, `www.alva.ai`, `alva.xyz`, `stg.alva.ai`, `stg.alva.xyz`),
    with no port, credentials, path, query or fragment. Otherwise the origin
    is derived from the base URL.
  - The CLI's `loadConfig` sets `webOrigin` from an allowed
    `ALVA_WEB_ORIGIN`. Otherwise, on a loopback base URL, it uses
    `ALVA_ENV`, which sandboxes set: `prd` is `https://alva.ai`, `stg` is
    `https://stg.alva.xyz`.
  - The `ALVA_ENV` table is a `Map`, so `constructor` or `__proto__` gives
    nothing.
  - History: the first version accepted any http(s) `ALVA_WEB_ORIGIN`, which
    nothing sets, so STG sandboxes would have linked to `https://alva.ai`.
    The second version put `alvaEnv` in the SDK config; the Occam pass moved
    it into the CLI, to avoid a permanent public option.
- **D5. Semver.** `client.v1.steward` is kept and deprecated, not removed,
  and the exported `StewardResource` class stays the GraphQL one. A user who
  wants to name the v2 class writes `AlvaClient['steward']`. The Occam pass
  dropped the `StewardV2Resource` alias, because exported names are
  permanent and no external user exists.

## Steward IDs and callers (investigation, 2026-12-01)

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
  `alva steward` command and no output field.
- **The Agent's system prompt** (`steward/agent_template.js`) still says
  "Report every decision with `alva steward decide`". That line is stale:
  Inbox envelopes carry no v2 IDs, and the only v2 IDs the Agent can get
  come from `alva steward pending` and `status`.
- **The gateway takes only canonical D16 IDs.** `rest.DecodeID` calls
  `nodeid.DecodeType`, which accepts no numeric or UUID form.
- **Conclusion.** No current caller passes `alva steward` a numeric or UUID
  ID or reads `requestId`, so the v2 CLI does not break the steward.
  Recommended, not blocking:
  - Backend drops or rewrites the stale prompt line;
  - Dispatch's artifact test, which asserts the 0.39 GraphQL calls, is
    rewritten in checklist step 11.
- **`secrets get` callers.** The skills (`skills/alva/references/secret-manager.md`
  in the public skills repository and in sdk-monorepo) show the command and
  read no field. The Slim Skill tells agents not to call it. Fields are only
  added.

## Deviations from the primary record: still on `/api/v1`

As of part 1; part 2 (below) moves these.

Ordering constraint: sandbox-agent-ts step 12 makes the run's route replace
any key with the run's token. Once it advertises the capability, every
command still on `/api/v1` fails inside runs. So:

- **Feed alerts and history by owner and name.** Covers
  `alert enable|disable --automation <owner/name>`, `subscribe-feed`,
  `unsubscribe-feed`, `notification-history list-feed` and
  `alert history --automation <owner/name>`.
  - The routes they need are merged (alva-gateway#1583):
    `GET /api/v2/automations/by-name/{owner}/{name}` and
    `DELETE /api/v2/me/notification-subscriptions?automationId=`.
  - They move in the follow-up PR, which must ship before step 12 part 2.
- **`alert group list|enable|disable`.** This change had moved it to
  `GET /me/origin-session`, `/sessions/{id}/group-chat` and
  `/sessions/{id}/group-subscriptions`. The final review reverted that
  because gateway main marks all four routes `group-guests=no`.
  - The command stays on `/api/v1` exactly as on main, and
    `client.v1.channelGroupSubscriptions` is not deprecated. The added
    `channelGroupSubscriptions.groupChat`, `subscribe` and `unsubscribe`
    and `user.originSession()` are removed.
  - Corrected reason: the gateway follow-up investigation (alva-gateway#1585,
    `docs/changelogs/2026-12-01-agent-gap-routes-followups.md`) found the
    move was not a regression.
    - Only guest-mode group turns get a `group_guest_sandbox` key.
      Binding-owner group turns run as the linked real user, and the v2
      routes already admit them.
    - Group guests are refused on v1 too: Backend's lookup answers 404, and
      v2 refuses them at the gateway with 403.
  - So it moves in the part 2 follow-up together with the by-name feed
    commands, before step 12 part 2. Serving group guests at all needs
    Backend work and a product decision.
- **`trading subscribe --execute-latest`.** Backend refuses
  `initialOrders: FOLLOW_LATEST_SIGNAL`
  (`internal/markets/portfolio/create_subscription.go`), so it keeps
  `client.v1.trading` and its flags (`--source-username`, `--source-feed`,
  numeric IDs). It moves when Backend accepts that mode.

## Occam pass (final review)

- **Removed: the keyless fail-fast for `/api/v1` and GraphQL calls.** The
  gateway already answers execution tokens on legacy doors with 403
  `CREDENTIAL_NOT_ACCEPTED`. A client-side refusal would also hide those
  calls from the legacy-door metric during 2a.
- **Removed: `StewardResource.digestFirstContext`.** Nothing calls it.
- **Removed: the `StewardV2Resource` alias and the
  `ChannelGroupSubscriptionsResource` export.** The option types stay.
- **Removed: `AlvaClientConfig.alvaEnv`** (D4).
- **Removed: a config test** that also passed on main.

## Verification

- `npm ci --ignore-scripts`: no `pre-push` hook was written into the shared
  gitdir.
- `npm run openapi:sync -- <gateway openapi.json at 5b05c02a>`;
  `cmp` with the source: identical. Then `npm run openapi:gen`.
- Baseline on `origin/main` `76f54b3`: `npx vitest run` passed 75 files, 1302
  tests.
- **RED before each rule.**
  - Keyless mode and `webOrigin`: 16, then 12 client tests failed.
  - `ALVA_WEB_ORIGIN`: config tests failed.
  - The fallback rule: 9 secrets tests failed.
  - The keyless no-fallback: 1 test failed.
  - The `/api/v1` error with its `cause`: 3 tests failed.
- **GREEN after the final review:**
  - `npm run lint`: exit 0;
  - `npm run format:check`: "All matched files use Prettier code style!";
  - `npm run typecheck`: exit 0;
  - `npm test`: 76 files, 1361 tests passed. The deprecated GraphQL steward
    tests and the v1 group tests are as on main; the v2 steward tests are in
    `test/resources/stewardV2.test.ts`;
  - `npm run build`: exit 0. `prebuild` fetched the public design-system
    files, and no vendored file changed.
- **Mutations.** Each was caught by a failing test, then restored:
  - fall back on any 403: 1 failed;
  - fall back on any error: 4 failed;
  - the keyless no-fallback removed: 1 failed;
  - the `/api/v2` error thrown instead of the `/api/v1` one: 3 failed;
  - no `cause`: 3 failed;
  - a loopback host is any `http:` URL: 3 failed;
  - `_requireAuth` ignores `brokered`: 3 failed;
  - `brokered` ignores a configured key: 1 failed;
  - `brokered` ignores a PBSV token: 1 failed;
  - `hasV2Credential` ignores `brokered`: 1 failed;
  - the web-origin host allowlist removed: 1 failed;
  - http accepted for the web origin: 1 failed;
  - the CLI takes `ALVA_WEB_ORIGIN` without the allowlist: 1 failed;
  - `ALVA_ENV` used on any base URL: 1 failed;
  - a plain-object `ALVA_ENV` lookup: 4 failed (`constructor`, `toString`,
    `__proto__`, `hasOwnProperty`);
  - the `--first` range check removed: 1 failed;
  - the last held page sets the window: 2 failed.
- **Built CLI.** `node dist/cli.js secrets get --name KEY` ran against a local
  echo server, with no key and an empty `XDG_CONFIG_HOME`:
  - with `ALVA_ENDPOINT=http://127.0.0.1:<port>/run-route` it sent
    `GET /run-route/api/v2/me/secrets?pageSize=200` and
    `GET /run-route/api/v2/me/secrets/secret_0k1/value`, both with no
    credential header, and printed the Secret with its value;
  - with `ALVA_ENDPOINT=http://127.0.0.2:9` it exited 1 with
    `UNAUTHENTICATED`, sending nothing.
- **Steward tests** run end to end through the fake `/api/v2` server
  (`test/fakeV2.ts`), which also refuses bodies the contract refuses. Its
  routes have no gateway access policy, so the final review checked the
  routes left in this change against gateway main's `policy.golden`.
- **Not run:** the STG E2E of the primary record (Stage 2a: `alva secrets
get` inside a run). It needs the Backend platform token and the sandbox
  route deployed.

## Part 2: the by-name feed commands, `alert group` and `--execute-latest`

The follow-up the sections above name. Contract: alva-gateway
`pkg/v2/api/openapi/openapi.json` at `52204402`, vendored byte for byte
(separate commit). It adds #1583's routes; the Signal fixture gains the
members #1583 and #1587 made required.

| Command                                                        | Before                                            | After                                                                                                                                                                          |
| -------------------------------------------------------------- | ------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `alert enable --automation`, `subscriptions subscribe-feed`    | `POST /api/v1/subscriptions/feed/{u}/{n}`         | `GET /api/v2/automations/by-name/{owner}/{name}`, then `POST /api/v2/me/notification-subscriptions`                                                                            |
| `alert disable --automation`, `subscriptions unsubscribe-feed` | `DELETE /api/v1/subscriptions/feed/{u}/{n}`       | by-name, then `DELETE /api/v2/me/notification-subscriptions?automationId=` (every channel); fallback below                                                                     |
| `alert history --automation`, `notification-history list-feed` | `GET /api/v1/feed/{u}/{n}/notifications`          | by-name, then `GET /api/v2/me/notification-deliveries?automationId=`                                                                                                           |
| `alert group list` / `enable` / `disable`                      | `/api/v1/channel/group-subscriptions?session_id=` | `GET /api/v2/me/origin-session`, then `GET /sessions/{id}/group-chat` / `POST /sessions/{id}/group-subscriptions` / `DELETE /sessions/{id}/group-subscriptions/{automationId}` |
| `trading subscribe --execute-latest`                           | `POST /api/v1/trading/subscribe`                  | keyless: refused before sending; with a key: unchanged                                                                                                                         |

- **P1. Unsubscribe by name for an unreadable automation.** by-name keeps
  its read check (primary record D11, "2a findings"; alva-gateway
  `docs/changelogs/2026-12-01-v2-agent-gap-routes.md`). On by-name
  `NOT_FOUND` (404) or `PERMISSION_DENIED` (403), `unsubscribeFeed` lists
  the caller's subscriptions and collects the automations whose
  `automationName` is the name. The row carries no owner, so each is read
  (`GET /automations/{id}`, one at a time: usually one or two, and a failed
  read fails the call at once, with no sibling reads left retrying; a
  `Promise.all` from review was reverted): a readable one is excluded, because by-name
  answers exactly what that read answers, so a readable automation of that
  name is another owner's. One left is removed; none is `NOT_FOUND`;
  several are `INVALID_ARGUMENT` with `details.automationIds`. A deleted
  automation's rows have no name and are removed by ID (`alert disable
--automation-ids`). `INSUFFICIENT_PERMISSION` and other failures are
  thrown without the fallback. The read is a refinement of the gateway
  record's rule ("exactly one matching automation"): without it, a typo in
  the owner would remove another owner's same-named feed.
  - Residual (Codex review): an unreadable automation's owner is unknown.
    No route or Backend RPC returns it (gateway record above), so when the
    named automation has no subscription, the caller's one unreadable
    subscription of that name is taken even if another owner's. Such a
    subscription delivers nothing: Backend re-authorizes each personal
    subscriber at delivery (`classifyFeedAlertRecipients`,
    `internal/notification/notification/resolver_feed_alert.go`). The output
    names the removed `automationId`.
- **P2. Output.** The `/api/v2` shapes (Toolkit 1.0, D1 above):
  `SubscribeResponse` for enable, `NotificationDeliveryList` for history,
  `GroupChat` and `GroupSubscriptionChange` for the group commands. Disable
  keeps `{ok: true}` and adds `automationId`, as `briefed` keeps
  `{"ok": true}` (the route answers `{}`).
- **P3. IDs in flags.** `--channel-id` takes a Channel ID and group
  `--automation-ids` an Automation ID, as the batch flags have since 1.0. A
  number is refused before sending: a v2 ID is never all digits, and clients
  do not encode IDs (alva-gateway `pkg/v2/nodeid`: "IDs are opaque to
  clients").
  - **`--channel-id current`** names the channel of the run's session, for
    the topic-channel alerts the channel prompt asks for. `GET
/me/origin-session` resolves the session `X-Alva-Origin-Session-Id`
    names: Backend `BatchGetSessions` gives a channel's main session
    (`GetChannelByMainSession`) or a task's session its channel, and the
    gateway returns it as `channelId` (`pkg/v2/api/channel/sessions.go`).
    No `ALVA_SESSION_ID` is a usage error before sending; a session of no
    channel (`channelId: null`, an IM group or a standalone session) is
    `INVALID_ARGUMENT`; a foreign or malformed one is the gateway's
    `NOT_FOUND`.
  - The number refusal points to `--channel-id current` and never to the
    Agent channel: an agent that passed a number meant another channel.
- **P4. Group guests.** All four group routes are `group-guests=no`; a
  guest's execution or key holds no permission, so the first call
  (`/me/origin-session`) is 403 `INSUFFICIENT_PERMISSION`. `alert group`
  turns that call's 403, and only that call's, into a message that group guests cannot read or change
  group alerts (human decision 2026-12-01), keeping the code, status and
  `requiredPermission`, with the gateway's error as `cause`. Any other error
  is unchanged, so a credential with `channel:read` but not `channel:write`
  keeps the gateway's own error on the change. Binding-owner turns hold the
  agent set, so the message cannot be reached by them. The client no longer
  checks that the origin session is a number: the gateway answers
  `NOT_FOUND` for a malformed one (`sessions.go`, `errNoOriginSession`).
- **P5. `--execute-latest`** (human decision 2026-12-01: dropped for
  agents). In keyless mode (`client.brokered`) it is a usage error before
  sending; with a key it stays `client.v1.trading.subscribe`. The embedded
  catalog already refused the flag.
- **SDK.** Added `automation.getByName`, `subscriptions.subscribeFeed`,
  `unsubscribeFeed`, `unsubscribeAutomation`, `notifications.listFeed`,
  `user.originSession` and `channelGroupSubscriptions.groupChat`,
  `subscribe`, `unsubscribe`, and the option types. Deprecated:
  `client.v1.subscriptions`, `client.v1.notifications`,
  `client.v1.channelGroupSubscriptions`. `client.v1.trading` stays.
- **What still calls `/api/v1`** (none under a run's token):
  `--execute-latest` with a key; `secrets get` with a key after the
  `/api/v2` refusal; reads without any credential (`client.v1.playbooks`,
  `playbookSkills`, `fs`); the `auth login` code exchange. `data-skills`
  reads the Arrays service (`arraysBaseUrl`), and `playbookRuntime.ts` is the
  Playbook page runtime, not the CLI.

## Remaining work

- **Agent prompts (sandbox-agent-ts, step 12 part 2).**
  - `CHANNEL_GROUP.md` names `--automation-ids <automation_id>` (already
    planned).
  - **Gate for the sandbox capability PR:** `CHANNEL.md` tells the agent to
    pass the prefill's numeric channel id as `--channel-id` for
    current-topic-channel alerts, which `/api/v2` cannot take (already so
    for `--automation-ids` in 1.0). It must say `--channel-id current`
    before Toolkit 1.1 is in the image.
- **Part 1** merged as toolkit-ts#233 after Toolkit 1.0.0; **part 2** is
  above, before sandbox-agent-ts step 12 part 2.
- **Backend.** Drop or rewrite the stale `alva steward decide` prompt line.
- **Release order.** Release Toolkit only after alva-gateway#1577 (the value
  route) and #1583 (by-name, unsubscribe all) are live where they are
  used. A gateway without the value route answers 404,
  which does not fall back, so `secrets get` would fail for API keys too.
- **Then:** the Toolkit 1.1 release, then sdk-monorepo Dispatch (checklist
  step 11), whose artifact test is rewritten for `/api/v2`.
- **Next major version:** remove `client.v1.steward`.
