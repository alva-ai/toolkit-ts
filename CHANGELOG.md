# Changelog

Releases before 1.0.0 are listed under the repository's tags.

## Unreleased

### Added

- `alva trading keys orders preview|place --leverage <1-3>`
  (`TradingOrderRequest.leverage`): the leverage a perpetual opens at, on
  isolated margin. Left out, it is 1.
- `alva trading keys orders preview|place --open-short`
  (`TradingOrderRequest.openShort`): the sale opens a short position or adds
  to one. Without it a sale only closes.
- `alva trading keys stops set|remove`
  (`client.trading.keys.setPositionStop()`): the stop on a position a key
  holds.
- `maxLeverage` of keys and pairs, `leverage` of orders, and `leverage`,
  `marginUsd` and `stop` of positions, from alva-gateway#1819.

## 1.9.0 (2026-12-25)

### Added

- `alva thesis overview get|refresh` (`client.theses.overview()`,
  `refreshOverview()`), in the terminal and embedded CLIs: read a Thesis's
  Overview, or refresh it now. A refresh returns at once and costs the caller
  credits only when it updates the Overview.

## 1.8.0 (2026-12-21)

### Added

- `TradingKey.holdings` (`TradingKeyHolding`): the holdings a v2 key
  manages, in `trading keys describe` and `list` once the gateway serves
  them.

### Changed

- `alva trading keys ... --key-id` also takes alxd's `tk_…` key id (the
  `key_id` of the sandbox's `RequestTradingKey` card) and sends it as the
  key's /api/v2 ID; `tradingKeyRestId` does the same in the SDK.
- Trading keys work in the user's own conversations too (an Alva channel,
  an IM direct chat, in their own sandbox), not only in scheduled tasks:
  `TRADING_KEY_NOT_FOUND`, `TRADING_NOT_ALLOWED` and key-selection messages,
  `alva trading keys --help` and `docs/agent-trading-keys.md` describe both,
  with the conversation flow (preview every leg; otherwise
  `RequestTradingKey`; next message: describe, preview, place, sells first;
  an unsigned card is reminded, not requested again, until its key expired)
  (mono-meta `docs/changelogs/2026-12-20-conversational-trading.md`).

### Removed

- `alva comments` (`create`, `pin`, `unpin`), `alva playbooks comments`
  and `client.comments` (`CommentsResource`): Playbook comments are retired
  and gateway alva-ai/alva-gateway#1701 removes their /api/v2 routes.
  Comments move to Theses (alva-ai/alva-backend
  `docs/changelogs/2026-12-17-thesis-comments-and-likes.md`).

## 1.7.0 (2026-12-16)

### Added

- `client.lake.uploadObject` and `alva lake objects put --file` store
  objects of up to 5 GiB straight in object storage: a local file over
  48 MiB is sent in resumable 16 MiB chunks, then recorded (gateway #1689, #272).
  `alva lake objects get --output <file>` downloads an object of any size in
  ranged reads.

## 1.6.0 (2026-12-15)

### Added

- `alva lake` and `client.lake` cover the Personal Data Lake, the caller's
  own datasets under `~/lake`. Subcommands are `summary`,
  `datasets list|get|create|update|delete`,
  `records write|list|get|delete`, `objects put|get` and `query`. Records
  and objects are read from ALFS paths, and from local files in the
  terminal. The generated /api/v2 contract adds the lake routes of
  gateway #1677 (#270).

## 1.5.2 (2026-12-12)

### Changed

- The generated /api/v2 contract follows gateway #1658 (#267).
  `POST /theses/{thesisId}/trader/engine-runs` now specifies a 202 response
  with `status` (`QUEUED`, `COALESCED` or `DEFERRED`) and `nextCheckAt`. The
  attach body carries only `automationId`, and
  `DELETE /theses/{id}/cronjobs/{id}` is gone.

### Fixed

- `thesis automations attach|detach --cronjob` and the SDK's cronjob
  targets are refused locally, before any request, with the recovery
  advice to release the cronjob as an automation first (#266).
- `automation create` reconciles a failed registration against the
  caller's automations. When the registration is still not confirmed, it
  attempts to pause the producer and reports `recoveryId` and
  `producerPause` (`paused`, `refused` or `unconfirmed`) (#266).

## 1.5.1 (2026-12-11)

### Fixed

- A POST, PUT or PATCH without a body sends `body: ''` and
  `Content-Length: 0` (#264, port of #256 from 0.39.1). The jagent
  runtime's fetch (ALPI's alva tool, `alva run`) sent no length for an empty
  body, and the load balancer answered 411 Length Required for body-less
  writes such as `automation pause|resume` and `deploy pause|resume`.

## 1.5.0 (2026-12-11)

### Added

- `alva thesis automations list|attach|detach` and
  `client.theses.listAutomations|attachAutomation|detachAutomation` (#252):
  the author attaches automations (feeds) to a Thesis, at most 50. Archiving
  the Thesis or pausing its Trader pauses the attached ones that are running,
  and unarchiving or resuming undoes only its own pause. Standalone cronjobs
  do not attach: `--cronjob` is refused by the server (#263).
- `alva thesis asset-candidates --tickers` looks tickers up without a model
  (#262).

### Changed

- `alva functions register` refuses the retired `--run-as-service-account`
  and `--clear-run-as` flags: a function runs as its caller (#258).
- Agent help describes an accepted proposal as a trade, not a rebalance
  Update (#259).

## 1.4.0 (2026-12-09)

### Added

- Agent help for research Theses (`#248`): documents `--track-return` /
  `returnPreview.research` and stance `NONE` in CLI agent help and dispatch
  guidance (`docs/changelogs/2026-12-08-research-thesis.md`).

- `alva trading keys`: an agent in a scheduled task trades in alxd with the
  trading key the user authorized for that task with a passkey
  (alva-ai/alxd#19). `keys list` (`GET /api/v2/me/trading-keys`, the run's
  live keys), `keys describe` (limits, available USD, each account's order
  fields and values, and rules), and `keys orders preview|place|list|get|cancel`.
  `preview` and `place` take `--account-id <TradingAccount ID>` and one typed
  order (`--order <json>`, or `--order-file` in the terminal) in protojson, a
  JSON object with one member such as `okxSpot`, spelled exactly as
  `describe` lists it (`baseQty`, `SIDE_BUY`, `ORDER_TYPE_LIMIT`); an order
  naming a member twice, at any depth, is refused before sending. `place`
  and `cancel` require `--idempotency-key`: a decision ID the agent
  generates and saves before placing (or the run's ID plus the order's
  index), reused only to retry that exact order; a new order takes a new
  key. `place` and `cancel` also require `--key-id` and never pick a key
  (alxd dedupes per key, so a retry on another key could place an order
  twice): the agent takes the key ID from `describe` (`key.id`), saves it
  with the idempotency key, and passes both on every retry; without it they
  are refused before any request. `describe`, preview and the order reads
  may leave `--key-id` out: they use the run's only key, or the only one
  covering `--account-id`; otherwise they fail with the candidates (id,
  accounts, expiry) in `details.candidates`. Preview, place and cancel
  print the `keyId` they used, and errors from the request (or the SDK's
  own checks) carry it in `details.keyId`; a flag refused before any
  request does not. A missing `--key-id` on `place` or `cancel` is a JSON
  `INVALID_ARGUMENT` error like any other (`invalidParams` names
  `--key-id`). `orders list --limit` is sent as `pageSize` (default
  100, at most 500; the newest orders, no next page). Keys and orders read
  back as the GraphQL types write them (`side` `BUY`, `status` `FILLED`, an
  unknown `status` passed through); only the order payload is protojson.
  Refusals keep their `reason` and say what to do for the command that
  failed: `TRADING_KEY_NOT_FOUND` (404), `TRADING_NOT_ALLOWED` (403),
  `ORDER_REFUSED` (409), and `IDEMPOTENCY_KEY_REUSED` (422, the same key with a
  different order). Only a refused place is told to place again (with a
  new key); a refused preview is told to preview again, and a failed
  cancel to read the order and never place a new one in its place. Same
  paths in the embedded agent CLI, without `--order-file`. SDK:
  `client.trading.keys` (`list`, `select`, `describe`, `previewOrder`,
  `placeOrder` and `cancelOrder`, which require the key ID, `orders`,
  `order`) and `selectTradingKey`. Agent guide:
  `docs/agent-trading-keys.md`. The gateway serves the routes
  (alva-ai/alva-gateway#1632). The types are the /api/v2 contract's
  (`Schema<'TradingKey'>` and the rest), except the typed order (`order`,
  `request`), whose type is written from alxd's proto. A holder type or
  status the gateway does not know arrives as `UNKNOWN`
  (`docs/changelogs/2026-12-09-trading-keys.md`).

### Changed

- The /api/v2 contract (`openapi/alva-platform-v2.json`) is synced to
  alva-gateway `3c29215`:
  - `ThesisVersion`, `FollowedThesis` and `FollowedThesisUpdate` no longer
    have `title`, because the gateway no longer returns it;
  - `RebalanceProposal` gains `review`, and its condition gains `evidence`,
    `figures` and `observedBarAt`;
  - `ReturnPreview` gains `research`, and `Candle` gains `tradeDate`;
  - the types of the new routes (signal sources, a Thesis's trader, visuals)
    are generated (`docs/changelogs/2026-12-09-trading-contract-types.md`).

## 1.3.0 (2026-12-08)

### Added

- `alva thesis create --remixed-from <thesis id>` publishes a Remix of another
  author's Thesis: the new Thesis shows "Remixed from" that Thesis, and its
  author is told. Refused with reason `THESIS_REMIX_OWN` for one of your own
  Theses and `THESIS_REMIX_SOURCE_NOT_FOUND` when the id names no Thesis.
  SDK: `remixedFromThesisId` in the `client.theses.create` body. The terminal
  CLI only; the embedded CLI refuses the flag. Needs alva-gateway #1619 and
  alva-backend #4184.

## 1.2.0 (2026-12-04)

### Added

- `alva thesis sources get|set --id <id> [--alva ...] [--mine ...]` reads and
  changes where one of the caller's Theses looks for Signals (`alva`: Alva's
  channels; `mine`: kinds of the caller's own sources). `set` is a merge
  patch: a list not given stays. SDK: `client.theses.sources(id)`,
  `lastSources()`, `updateSources(id, patch)`. Needs alva-gateway #1586 and
  alva-backend #4146.
- `alva data-skills discover <query> [--context <text>] [--json]` asks Arrays
  which endpoints answer a data need (`POST /api/v1/alva/endpoint-docs`) and
  prints the selected endpoints' current documents with their skills' shared
  rules, or `NO_MATCH`, `NEEDS_CLARIFICATION` or `UNSUPPORTED` with the next
  step. It runs in the caller's Jagent runtime with their Arrays JWT (no Alva
  credits); a missing JWT or a 401 runs `alva arrays token ensure` and
  retries once. A `MATCH` without complete documents or skill rules is an error. Only
  the documents leave the runtime: an HTTP error keeps its status and error
  code, and a result containing the JWT is refused.
  SDK: `client.dataSkills.discover({ query, context })`.

### Fixed

- `alva whoami` works with a key limited to chosen permissions that lacks
  `account:read`. When reading the account (`GET /api/v2/me`) is refused with
  403 `INSUFFICIENT_PERMISSION`, it exits 0 with `_meta` (profile, endpoint,
  `key` and `arrays_jwt`) and no account fields, and `_note` names the missing
  permission and the `alva auth login --permissions ...` command that adds it.
  It skips the minimum-version warning, which needs the account. Other errors
  still fail.
- The CLI no longer prints a sandbox run's route key. When the base URL is a
  loopback route with a path (`ALVA_ENDPOINT=http://127.0.0.1:<port>/<route-key>`),
  whose path calls the platform as the run while the route is open,
  `alva whoami`'s `_meta.endpoint` and the `--base-url` of a suggested
  `alva auth login` command show only its origin (`http://127.0.0.1:<port>`).
  Other base URLs print as before.

## 1.1.1 (2026-12-03)

### Fixed

- `alva broker` names the account fix instead of a network error. `--account`,
  `accounts` and an `account` member of a `--stdin` intent are refused before
  sending, as a `rejected` envelope (`invalid_args`, exit 1) that names
  `--account-id <BrokerAccount ID>` and `alva trading accounts`. A 400 from
  the invocation is `rejected` with every invalid parameter
  (`reason.invalidParams`); other failures stay `error` (exit 2) and add the
  HTTP status and problem code. `describe` and rejection messages print
  `--account-id` and `alva trading accounts` instead of trex's internal
  `--account` and `alva broker accounts`
  (`docs/changelogs/2026-12-03-broker-account-hints.md`).

## 1.1.0 (2026-12-02)

The commands agents use move to `/api/v2`, so they keep working when an Alva
run reaches the platform only with its execution token, which `/api/v1` and
GraphQL refuse (alva-backend `docs/changelogs/2026-12-01-agent-key-cutover.md`,
checklist step 10).

### Added

- Keyless mode: without a key, a base URL whose host is `127.0.0.1` or
  `localhost` (a sandbox run's loopback route, `ALVA_ENDPOINT`) is taken as
  authenticated: the route attaches the run's token, and the client sends no
  credential header (`client.brokered`). Any other base URL without a key
  still fails with `UNAUTHENTICATED` before sending.
- Links: the SDK's `webOrigin` sets the web origin of printed links
  (`client.webOrigin`) when it is an https origin on an Alva web host
  (`alva.ai`, `www.alva.ai`, `alva.xyz`, `stg.alva.ai`, `stg.alva.xyz`), with
  no port, path, query or fragment; other values are ignored and the origin
  is derived from the base URL, as before. The CLI sets it from
  `ALVA_WEB_ORIGIN`, or, on a loopback base URL, from `ALVA_ENV` (`prd` is
  `https://alva.ai`, `stg` is `https://stg.alva.xyz`).
- `secrets.value(secretId)` and `secrets.getByName(name)` (the metadata and
  the value).
- `client.steward` on `/api/v2/steward`: `decide`, `forward`,
  `sendMessage`, `recordBriefing`, `heldDeliveries`, `digest`,
  `digestPendingDeliveries` and `publishDigest`. Name its class as
  `AlvaClient['steward']`; `StewardResource` still names the GraphQL class of
  `client.v1.steward`.
- One feed by owner and name on `/api/v2`: `automation.getByName(owner,
name)` (`GET /api/v2/automations/by-name/{owner}/{name}`, the `Automation`
  `inspect` returns, for a caller who may read it);
  `subscriptions.subscribeFeed(owner, name, { channelId })` (the
  `SubscribeResponse`); `subscriptions.unsubscribeFeed(owner, name)`, which
  stops the alerts on every channel and returns `{ automationId }`;
  `subscriptions.unsubscribeAutomation(automationId)` (`DELETE
/api/v2/me/notification-subscriptions?automationId=`, `{}`); and
  `notifications.listFeed(owner, name, query)` (the
  `NotificationDeliveryList`). `unsubscribeFeed` also stops an automation
  the caller can no longer read: when the name lookup answers `NOT_FOUND` or
  `PERMISSION_DENIED`, it takes the automation of that name among the
  caller's subscriptions (`automationName`) that the caller cannot read (no
  route gives an unreadable automation's owner, and such a subscription
  delivers nothing); a readable one of that name is another owner's and is
  never removed. None
  is `NOT_FOUND`; several are `INVALID_ARGUMENT`, with their IDs in
  `details.automationIds`. A deleted automation's subscriptions carry no
  name: remove them by ID (`subscriptions.unsubscribeBatch`, CLI `alert
disable --automation-ids`).
- CLI `--channel-id current` (`alert enable`, `subscriptions subscribe`):
  inside an Alva run, the channel of the run's session, which `GET
/api/v2/me/origin-session` resolves from `ALVA_SESSION_ID`. Without an
  origin session it is refused before sending; for a session of no channel
  (an IM group or a standalone session) it is `INVALID_ARGUMENT`.
- Group alerts on `/api/v2`: `user.originSession()` (`GET
/api/v2/me/origin-session`: the Session the client's
  `X-Alva-Origin-Session-Id` names, with its channel) and
  `channelGroupSubscriptions.groupChat(sessionId)`,
  `subscribe(sessionId, automationId)` and
  `unsubscribe(sessionId, automationId)`.

### Changed

- `alva steward *`: GraphQL `/query` → `/api/v2/steward/*`. Flags are
  unchanged; their IDs are the API's: `--delivery-id(s)` take StewardDelivery
  IDs (`steward_delivery_0…`), `--digest-run-id` a Digest ID (`digest_0…`;
  for `briefed`, the briefKey `send` printed), and `--request-id` is the
  Idempotency-Key of `forward` and `send`. Output is the `/api/v2` shapes:
  `decide` prints `{id, state}`; `forward` adds `id`; legacy `send` prints
  `{channelMessageId, briefKey}` (was `requestId`); `pending` prints
  `{items, windowStartsAt, windowEndsAt}` (was `windowSinceMs` and
  `windowUntilMs`), each item a `StewardHeldDelivery` (`id`, `consumedAt`,
  `source.automationId|assetId|thesisId`, `category`); `pending
--digest-run-id` the list of `StewardPendingDelivery`; `status` and
  durable `send` the `StewardDigestRun` (`id`, RFC 3339 `*At` times).
  `briefed` still prints `{"ok": true}`, and `--first` still takes 1 to 100.
  ID formats and ID counts are now checked by the gateway, not before
  sending.
- `alva secrets get`: `GET /api/v1/secrets/{name}` → `GET /api/v2/me/secrets`
  and `GET /api/v2/me/secrets/{secretId}/value`. That route answers only an
  execution token; an API key or a session gets 403
  `CREDENTIAL_NOT_ACCEPTED`, and then `/api/v1` reads the value. If that
  read fails, its error is reported (such as `API_KEY_SCOPE_DENIED` or
  `NOT_FOUND`), with the `/api/v2` refusal as its `cause`. In keyless mode
  there is no fallback. It prints the `/api/v2` Secret with its `value`:
  `name`, `value`, `createdAt` and `updatedAt` stay, and `id`, `prefix`,
  `valueLength` and `version` are added.
- Playbook links in `alva playbooks` output use `client.webOrigin`.
- `alva alert enable --automation <owner/name>` and `alva subscriptions
subscribe-feed`: `POST /api/v1/subscriptions/feed/{username}/{name}` →
  `GET /api/v2/automations/by-name/{owner}/{name}`, then `POST
/api/v2/me/notification-subscriptions`. They print the `/api/v2`
  `SubscribeResponse` `{subscriptions: [NotificationSubscription]}`, as
  `--automation-ids` does (was `{subscription, feed_path}`, with snake_case
  members and numeric IDs). `--channel-id` takes a Channel ID (`channel_0…`),
  as with `--automation-ids` since 1.0 (was the channel number), or
  `current` inside an Alva run (above); 0 or none is the Agent channel.
- `--channel-id` of `alert enable` and `subscriptions subscribe`: a channel
  number is refused before sending, pointing to `--channel-id current`
  inside a run (`/api/v2` takes only Channel IDs; it answered
  `INVALID_ARGUMENT` before).
- `alva alert disable --automation <owner/name>` and `alva subscriptions
unsubscribe-feed`: `DELETE /api/v1/subscriptions/feed/{username}/{name}`
  → `GET /api/v2/automations/by-name/{owner}/{name}`, then `DELETE
/api/v2/me/notification-subscriptions?automationId=`, which stops the
  alerts on every channel. They print `{ok: true, automationId}` (adds
  `automationId`). An automation the caller can no longer read is found by
  its name among the caller's alerts (`unsubscribeFeed`, above); a deleted
  one has no name and is disabled with `--automation-ids`. One the caller
  can no longer read and has no subscription of now exits 1 with
  `NOT_FOUND`, where `/api/v1` printed `{"ok": true}` (it resolved the name
  without a read check). So a retry after a lost response to such a removal
  fails with `NOT_FOUND`.
- `alva alert history --automation <owner/name>` and `alva
notification-history list-feed`: `GET /api/v1/feed/{username}/{name}/notifications`
  → `GET /api/v2/automations/by-name/{owner}/{name}`, then `GET
/api/v2/me/notification-deliveries?automationId=`. They print the
  `/api/v2` `NotificationDeliveryList` page `{items, nextPageToken}`, as
  `--automation-id` does (was `{items, next_cursor, feed_path}`, whose items
  had `event_type`, `user_id`, `delivery_provider`, a lower-case `status`,
  Unix-seconds `created_at`, `error_msg` and `feed_id`). `--status` is
  upper-cased (`sent` is `SENT`), and `--cursor` takes the `nextPageToken`.
  A feed the caller cannot read fails as before: `/api/v1` checked read
  access too and answered `NOT_FOUND`; by-name answers `NOT_FOUND` or
  `PERMISSION_DENIED`.
- `alva alert group list|enable|disable`: `/api/v1/channel/group-subscriptions?session_id=`
  → `GET /api/v2/me/origin-session` (the run's numeric origin session,
  `ALVA_SESSION_ID`, sent as `X-Alva-Origin-Session-Id`), then `GET
/api/v2/sessions/{id}/group-chat`, `POST
/api/v2/sessions/{id}/group-subscriptions` or `DELETE
/api/v2/sessions/{id}/group-subscriptions/{automationId}`.
  `--automation-ids` takes one Automation ID (`automation_0…`, as `alert
list` and `alert group list` print it); a numeric feed ID is refused before
  sending. Output: `list --json` prints the `GroupChat` (`sessionId`, `app`,
  `remoteChat`, `viewerState.isAdmin`, `admin`, `subscriptions` with
  `automationId`, `eventType`, `enabled`, `subscribedByProfileId`,
  `createdAt`, `updatedAt`; was `{subscriptions}` with `event_type`,
  `target`, `subscribed_by_user_id` and `*_at_ms`), and the summary names the
  `automationId`; `enable` and `disable` print the `GroupSubscriptionChange`
  (`applied`, `reason`, `viewerState`, `admin`, `subscriptions`; was `ok`,
  `reason`, `caller`, `admin`, `subscriptions`). Group turns that run as the
  group's linked Alva user use it. A group guest's turn, which the gateway
  refuses (403 `INSUFFICIENT_PERMISSION`; `/api/v1` answered 404), gets a
  message that group guests cannot read or change group alerts, with the
  same code and the gateway's error as its `cause`.
- `alva trading subscribe --execute-latest`: in keyless mode it is refused
  before sending: subscribe without it (initial orders `NONE`, with
  `--signal-source-id`) and execute the latest signal in the Alva App.
  `/api/v2` refuses `initialOrders: FOLLOW_LATEST_SIGNAL`, and agents do
  not execute the latest signal. With an API key it is unchanged
  (`client.v1.trading.subscribe` on `/api/v1`).
- The vendored contract is alva-gateway `52204402`: it adds the routes
  above, and `Signal` and `FollowedThesis` gain members (`number`; `name`,
  `quoteSpeaker`, `clip`, `source.openUrl`, `source.publisher`).

### Deprecated

They stay until the next major version, and fail under an Alva run's
execution token, which `/api/v1` and GraphQL refuse.

- `client.v1.steward` (GraphQL): use `client.steward`. The exported
  `StewardResource` class and the `Steward*` param types are still the
  GraphQL ones.
- `client.v1.subscriptions` (`subscribeFeed`, `unsubscribeFeed`): use
  `client.subscriptions.subscribeFeed(owner, name)` and
  `unsubscribeFeed(owner, name)`.
- `client.v1.notifications.listFeed`: use
  `client.notifications.listFeed(owner, name, query)`.
- `client.v1.channelGroupSubscriptions`: use
  `client.channelGroupSubscriptions` with the Session ID of
  `client.user.originSession()`.

### Still on `/api/v1`

Every command agents use calls `/api/v2`. Only these still call `/api/v1`,
and none of them under an Alva run's token:

- `alva trading subscribe --execute-latest` with an API key
  (`client.v1.trading`); inside a run it is refused (above).
- `alva secrets get` with an API key, after `/api/v2` refuses it (never in
  keyless mode).
- Without any credential (no key and no run route): public Playbook,
  Skillhub and file reads (`client.v1.playbooks`, `playbookSkills`, `fs`).
- The `alva auth login` code exchange (`/api/v1/oauth/token`).

## 1.0.0 (2026-12-01)

1.0.0 moves the SDK and CLI to Alva's platform API, `/api/v2`, and exposes its
shapes as they are. CLIs and SDKs on 0.x keep working against `/api/v1`.
Migration notes: [README](README.md#migrating-from-0x-to-10).

### Added

- `alva auth login --read-only` / `--permissions <a,b>` / `--expires-in
<days>` ask for an API key limited to chosen permissions, which the browser
  page shows for approval. The profile keeps the granted permissions and
  expiry: `alva whoami` reports them under `_meta.key`, commands warn in the
  key's last week, and an error from a limited key carries a `hint` naming
  the `alva auth login --permissions ...` that adds the missing permission
  (or a full-access key when a key cannot hold it). `alva configure`'s Arrays
  JWT step is skipped, with a note, for a key without `credentials:write`.

### Breaking

- Outputs are the `/api/v2` API shapes. Every SDK result, and the CLI's JSON
  output (the default of commands without a human formatter, and `--json` on
  every command), is the JSON of the route the method calls: camelCase
  members, opaque string IDs (`thesis_0…`), `{items, nextPageToken}` pages,
  RFC 3339 times and decimal strings. The contract is the OpenAPI 3.1
  document served at
  [`GET /api/v2/openapi.json`](https://api-llm.prd.alva.ai/api/v2/openapi.json)
  and vendored as `openapi/alva-platform-v2.json`; the SDK's types are
  generated from it and exported (`Schema<'Thesis'>`, `components`, `paths`,
  `V2Query`). The CLI's human formatters are kept and read the `/api/v2`
  fields.
- Errors: an `AlvaError` from `/api/v2` carries the problem's `code`,
  `status`, `detail` (as `message`), `reason` (a public reason such as
  `IDEMPOTENCY_KEY_REUSED`, `PAGE_TOKEN_INVALID` or `INSUFFICIENT_CREDITS`;
  the `Problem` schema lists them), `type`
  (`https://alva.ai/problems/<reason or code>`), `requiredPermission`,
  `invalidParams` and `retryAfter`. One parser reads `/api/v2` problems and
  `/api/v1` errors. A route answer that is not a JSON object is
  `INVALID_RESPONSE` (502). The CLI's error JSON adds `reason` and `type`.
- Credentials: `/api/v2` methods take an API key. A client holding a
  `pbsvToken` or `viewer_token` is refused before anything is sent, with
  `CREDENTIAL_REQUIRED` (401): use `client.v1`, or the 0.36 browser bundle
  in a page.
- Browser: 1.x has no browser build. `dist/browser.global.js`
  (`@alva-ai/toolkit/browser`) is the published 0.36.0 bundle, unchanged, so
  unversioned unpkg URLs in published Playbook pages keep their 0.36
  behavior. Pin `https://unpkg.com/@alva-ai/toolkit@0.36/dist/browser.global.js`.
- Writes and retries: every POST and PATCH sends one `Idempotency-Key` per
  call, as an RFC 9651 string (`"<uuid>"`): the caller's `idempotencyKey`
  (or request ID) or a new UUID. A network error (also while a response
  body downloads), 409
  `IDEMPOTENCY_KEY_IN_USE`, 429 with a `Retry-After` of at most 30 s, and
  502, 503 and 504 are retried with the same key and body bytes: at most 3
  attempts within 60 s, waiting 0.5 s × 2^(n-1) ±20 % and at least
  `Retry-After`. 500, other 4xx and other 409s are not retried; neither is a
  timed-out or aborted attempt. GET and DELETE are retried the same way.

### Moved to `client.v1`

Methods without an `/api/v2` route keep their 0.x types, IDs and credentials
under `client.v1`, and move back when their route exists:

- `steward` (GraphQL `/query`), as `client.v1.steward`;
- `secrets.get` (the secret's value), as `client.v1.secrets.get`;
- `notifications.listFeed` by owner and name, as
  `client.v1.notifications.listFeed` (`notifications.list` takes the
  Automation ID);
- feed subscriptions by owner and name: `subscriptions.subscribeFeed` and
  `unsubscribeFeed`, and `alerts.enableAutomation` and `disableAutomation`,
  are `client.v1.subscriptions.subscribeFeed` and `unsubscribeFeed`;
- channel group subscriptions by numeric origin session
  (`channelGroupSubscriptions.context`, `list`, `subscribe`, `unsubscribe`;
  CLI `alert group`), as `client.v1.channelGroupSubscriptions`;
  `getGroupChatHistory` stays;
- `fs` with a PBSV or viewer token, or a public read without a credential,
  as `client.v1.fs` (the 0.x JSON and byte decoding);
- `trading.subscribe({ executeLatest: true })`, as
  `client.v1.trading.subscribe(params)` with v1's numeric IDs;
- Playbook and Skillhub discovery without an API key, as `client.v1.playbooks`
  and `client.v1.playbookSkills`;
- the `auth login` token exchange (`/api/v1/oauth/token`).

### Renamed and removed

- `trading.execute` is
  `trading.placeOrders(accountId, instruction, { idempotencyKey })`, on
  `POST /api/v2/broker-accounts/{accountId}/orders`.
- `--since` takes an RFC 3339 time only (a number is refused);
  `--newer-than` stays removed.
- `getByIds([])` returns `[]` without a request; reads that return `null`
  for a missing resource do so only on 404 (403 is thrown).
- Renamed: `markets.earningsPeriods` is `earningsCalendar`,
  `credits.items` is `entries`, `portfolio.summary` is `snapshot`,
  `trading.equityHistory` is `equity`, `deploy.getRunStatus` is
  `getDispatch`, `notificationPreferences.list` is `get`,
  `alerts.historyAutomation` is `history`, `alerts.updatePreference` is
  `updatePreferences`, `theses.setArchived` is `archive` and `unarchive`,
  and `playbooks.setVisibility` is `update`.
- Removed: `trading.accounts` and `trading.portfolio` (use
  `portfolio.accounts` and `portfolio.snapshot`), `fs.rawWrite` (`fs.write`
  takes bytes), `follows.addToWatchlist` and `removeFromWatchlist` (use
  `followAssets` and `unfollowAssets` with Asset IDs), and the methods moved
  to `client.v1` (above). The 0.x request and response types are gone: use
  the generated `Schema<'…'>` and `V2Query<…>` types.
- Removed with the retired screenshot endpoint: `screenshot.capture`, CLI
  `alva screenshot` and embedded `playbooks screenshot`.
- New: `markets.assetBySymbol`, `tradingPairs.list`,
  `theses.getByNumber` and `getVersionByNumber`, `playbooks.getBySlug`,
  `deploy.runStats`, the `schedules` Session Inbox methods
  (`listSession`, `putSession`, `pauseSession`, `resumeSession`,
  `deleteSession`), `follows.followAssets`, `unfollowAsset`,
  `unfollowAssets` and `followCounts`, `subscriptions.unsubscribe` and
  `notifications.list`.

### Per resource

Every resource takes and returns the `/api/v2` shapes; the changes by
resource:

#### Markets

- `markets.assetBySymbol(symbol, { assetClass })` returns the `Asset`;
  `narrative(assetId)`, `earningsCalendar(assetId)` (was
  `earningsPeriods(ticker)`) and
  `earnings(assetId, { fiscalYear, fiscalQuarter })` take its ID and return
  `AssetNarrative` (`latest`, `history`, `changes`), `EarningsCalendar` and
  `EarningsReport` (`preview`, `release`, `transcript`, `recap`, each with
  its `availability`). A
  narrative or report without coverage is the 404 problem; the empty context
  and the `MARKETS_*` codes are gone. `earnings` without a period reads the
  calendar's default one.
- The CLI keeps `--ticker` (the US listing, else the non-US one) and
  `--event` (selected from the calendar; `NOT_FOUND` when the calendar lacks
  it, never another quarter) and prints the `/api/v2` objects.

#### Trading pairs

- `tradingPairs.list(query)` returns one page of `GET /api/v2/trading-pairs`
  (exactly one of `q`, `symbol`, `base` with `instrumentType`, or
  `underlyingType`).
- `search` returns `TradingPair[]` (was `{ query, candidates, truncated }`)
  and `resolve` one `TradingPair`, still matched exactly and filtered by
  `market`, `instrumentType`, `underlyingType` and `quote`; `resolve` looks a
  complete pair up by its symbol. A pair's `symbol` is the canonical pair
  (was `tradingPair`), `base` the ticker (was `symbol`), `exchange` the
  market, `feeRate` a decimal string and `logo` the icon. The CLI prints the
  `/api/v2` fields; `--limit` cuts the list without a truncation note.

#### Company news

- `companyNews.create` takes a `CompanyNewsFeedConfig` (`initialLookbackHours`,
  `batchSize`; were `initial_lookback_hours`, `page_size`) and returns the
  `CompanyNewsFeed` (`id`, `cronjobId`; were `feed_id`, `cronjob_id`). The
  gateway validates the configuration (no client validator).

#### X

- `x.status()` returns the `XConnection`; `x.following(query)` and
  `x.posts(query)` take `{ pageSize, pageToken }` (were `{ first, after }`)
  and return `{ items, nextPageToken }` pages (no `edges`, `pageInfo` or
  `retrievedAt`); a post's `authorId` and `createdAt` are `null` when X
  reported none (were `''`). CLI `--limit` takes 1 to 100 and `--cursor` the
  `nextPageToken`.

#### Credits

- `credits.wallet()` returns the `Wallet` (`balance` and `todayUsed` as
  decimal strings, `balances` by grant; no `totalRemaining`).
- `credits.items(params)` is `credits.entries(query)`, returning a
  `CreditEntryList` page: a signed decimal `amount`, `reason` (was `op` and
  `source`), `automationId` (was `feedId`) and `occurredAt` (was
  `createdAtMs`); it no longer carries the wallet. The filters are the
  route's (`from`, `to`, `sessionId`, `playbookId`, `automationId`, `reason`,
  `direction`). `alva credits items` sends its window as RFC 3339 and
  `--after` takes the `nextPageToken` of the same window.

#### Arrays token

- `arraysJwt.ensure()` and `status()` return `DataSkillsTokenRefresh` and
  `DataSkillsToken`: `expiresAt` is RFC 3339 or `null` (was Unix seconds or
  0), `tier` is `FREE`, `PRO`, `MAX` or `null` (was `SUBSCRIPTION_TIER_*`),
  and `renewalNeeded` was `renewal_needed`. `alva whoami` reports the same
  object under `_meta.arrays_jwt`.

#### Run

- `run.execute(request, { idempotencyKey, timeoutMs })` takes a `RunRequest`
  (`code`, `entryPath`, `workingDir`, `args`, `maxHeapSizeMb`; were
  snake_case, with `timeout_ms` in the request) and returns the `Run`:
  `status` `SUCCEEDED` or `FAILED` (was `completed` or `failed`),
  `returnValue` (was `result`), `durationMs` and a decimal `creditsUsed`
  (were `stats`), `subscriptionRequired` and `entitlementFailure` (were
  `reject_reason`, `upgrade_url` and `entitlement_failure`).
- `alva run` prints the `Run` with `returnValue` decoded from its JSON text,
  as 0.x decoded `result`.

#### Functions and allowances

- Functions are addressed by their ID:
  `functions.register(playbookId, body)` and `list(playbookId, query)`
  return the `PlaybookFunction` and a `PlaybookFunctionList` page (find one
  with `{ name }`); `delete(functionId)`
  and `invoke(functionId, { parametersJson }, { idempotencyKey })` take the
  ID, and `invoke` returns the `FunctionInvocation` (`resultJson` as text,
  credits as decimal strings). The name cache and `{ function }` wrapper are
  gone.
- `getAllowance(playbookId)` returns the `Allowance` or `null`;
  `listAllowances(query)` an `AllowanceList` page;
  `createAllowance({ playbookId, credits })` the `Allowance`;
  `revokeAllowance(allowanceId)` deletes by ID. The CLI finds a function by
  `--function-name`, sends `--params` as written, and prints nothing for
  `delete` and `allowance revoke`.

#### Portfolio and trading

- One account ID: every method and CLI flag takes the BrokerAccount ID
  (`broker_account_0…`) that `portfolio.accounts` lists. `trading.accounts`
  is `portfolio.accounts({ modes })` with every mode but `READ_ONLY` (what
  `alva trading accounts` sends), and `trading.portfolio` is
  `portfolio.snapshot(accountId)` (one list, one snapshot).
- `portfolio.accounts(query)`, `snapshot(accountId)` (was `summary`) and
  `activities(accountId, query)` return `BrokerAccountList`,
  `PortfolioSnapshot` and `BrokerActivityList` (Money with decimal amounts,
  RFC 3339 times); the embedded subscriptions and Playbook names are gone
  (read `trading.subscriptions`).
- `trading.orders(accountId, query)` returns an `OrderList` page: `status`
  adds `EXPIRED` and `ERROR`, `positionEffect` is `OPEN`, `CLOSE` or `null`,
  and the filters are `origin` and the RFC 3339 `from` and `to` (no
  `source` or `since`). `trading.equity(accountId, { range })` (was
  `equityHistory`) returns the `EquitySeries`, whose points carry `equity`,
  `change` (against the previous point) and `changePercent`; the
  client-side window filter and `timeframe` are gone.
- `trading.placeOrders(accountId, instruction, { idempotencyKey })` executes
  an `OrderInstruction` (`ORDERS`, `ALLOCATE` or `PREDICT`; `dryRun`) and
  returns the `OrderExecution`. `subscribe(accountId, body, options)` takes a
  `CreateTradeSubscriptionBody` (`signalSourceId` is required; a feed is no
  longer found by owner and name), `unsubscribe(tradeSubscriptionId)`
  returns the stopped `TradeSubscription`, and `riskRules()` and
  `updateRiskRules(patch)` use `RiskRules` and a merge-patch
  `RiskRulesPatch` with decimal values: a rule not sent is unchanged, and a
  rule sent is whole (`enabled` and a non-null `value`).
- CLI: `trading update-risk-rules` replaces only the rules it names, each
  with both its `-value` and `-enabled` (`true` or `false`) flags; it no
  longer requires all six. A value is a plain decimal without an exponent,
  sent exactly without leading or trailing zeros (`2500.50` as `2500.5`).
- CLI: `trading execute` takes `--instruction` and `--idempotency-key` and
  refuses `--signal`, `--source-username` and `--source-feed`;
  `trading orders --since` takes RFC 3339 only; `trading equity-history`
  refuses `--timeframe`, `--since-ms` and `--until-ms`; embedded
  `trading accounts` and `trading risk-rules` read `/api/v2` instead of the
  broker.
- Broker: `alva broker … --account-id <BrokerAccount ID>` names the account
  as the invocation's `accountId`; the gateway refuses an argv `--account`
  and the `accounts` command (use `alva trading accounts`).

#### Theses

- Every method takes and returns the `/api/v2` schemas (`Thesis`,
  `ThesisVersion`, `NewThesis`, `ThesisUpdate`, `ThesisList`, ...); the 0.x
  snake_case shapes, the publication summaries and the response validators
  are gone.
- `create(body, { idempotencyKey })`; `update(id, body, { idempotencyKey })`
  is one `POST …/updates` that also sets `visibility` and `archived`, and
  absent members carry over instead of being cleared. `setArchived` is
  `archive(id, { expectedVersionId, note })` and `unarchive(...)`.
- `create()` returns the `Thesis` (0.38 returned `{thesis, url}`): the
  route has no web URL, so new `thesisUrl(thesis, webOrigin)` builds the
  page, `<web origin>/thesis/<number>`, with `webOrigin` from
  `webOriginFromApiBase(client.baseUrl)`. CLI `thesis create` still requires
  `--visibility public|private` and prints the Thesis; its help gives the
  page.
- `getVersion(versionId)` takes the Update's ID only; new
  `getByNumber(number)` and `getVersionByNumber(number, versionNumber)`.
- `list()` takes `assetId` (was `entityId`), `archived` (was `status`) and
  `pageSize`/`pageToken` (were `first`/`cursor`), and returns the
  `ThesisList` page without `scope`.
- `related()` throws reason `RELATED_THESES_GENERATING` (503, not retried)
  instead of answering `state: GENERATING`, and no other failure reads as
  generating. `signals()` returns the `SignalList` page (research state is
  `Thesis.research`).
- `setStarred()` returns `ThesisFollow`; `setSignalEnabled()` and
  `setVisibility(id, { visibility, confirmEndPaidRenewals })` return the
  `Thesis`.
- CLI `thesis`: JSON is the route's answer (no `unchanged` member: an
  identical Update returns `currentVersion.id` equal to
  `--expected-author-version-id`). `--entity-stances` takes
  `[{"assetId":"…","stance":"BEARISH"}]`; `--medias` takes
  `currentVersion.media` (`[{type, coverUrl, url}]`). `update --visibility`
  is optional; omitted `--entity-ids` and `--medias` carry over.
  `--title` is removed from `create` and `update` (an unsupported-flag
  usage error) and `--summary` is not accepted: a Thesis has no title and is
  named by `currentVersion.summary`, which Alva always generates.
  New `get --number`, `version get --number --version` (replacing
  `version get --id`), `archive --expected-author-version-id`, and
  `--confirm-end-paid-renewals` on `set-visibility` and `update`.
- The Signal setting (0.38.0-beta): `signalPreferences(id)`,
  `lastSignalPreferences()` and `updateSignalPreferences(id, patch)`, a merge
  patch (was `getSignalPreferences(id?)` and `setSignalPreferences(id, whole)`
  over `{kinds, min_importance}`); kinds and importance are the uppercase
  enums. `create()` takes `signalPreferences`, and the CLI's
  `signal-preferences set` sends only the flags given.
- Weights (0.38.0-beta): `assets[].weight` is a decimal string (`"0.4"`; was
  `entity_stances[].weight`, a number), and a partial set fails with reason
  `THESIS_WEIGHTS_INCOMPLETE` naming `assets[i].weight`. Reads carry
  `ThesisAsset.weight`, each position's `weight` and, with `detail`, the
  return's `allocation`. The client no longer checks that the server kept
  the weights: `/api/v2` refuses a member it does not know.

- The trade mode and rebalance proposals of #227 are native `/api/v2`
  methods on the generated types: `getTradeMode(id)` and
  `setTradeMode(id, {mode})` return the `DecisionModeSetting` (`MANUAL`,
  `AUTO` or `YOLO`; the route is `/decision-mode`);
  `listRebalanceProposals(id, {pageSize, pageToken})` returns the
  `RebalanceProposalList`; `acceptRebalanceProposal(id, proposalId)` and
  `declineRebalanceProposal` return the `RebalanceProposal`. They take the
  Thesis ID (`thesis_0…`), not its number; 0.39's `thesisRebalanceV2` mapping
  (snake_case, epoch milliseconds, `long|short|none`) is gone. CLI
  `thesis trade-mode get|set` and `thesis proposals list|accept|decline` print
  those shapes; `--mode` takes manual, auto or yolo.
- `watchpoints()` entries carry `condition` (a `WatchpointCondition` or
  `null`) and a `ThesisVersion` carries `rebalance` (`null` except on a
  rebalance Update), as the route answers.

#### For You

- `forYou.list(query)` returns the `FeedEntryList` page and
  `theses(query)` the `ForYouItemList` page (`ranking` `THESIS_ONLY` by
  default); an item carries the recommended `version` and the current
  `thesis` apart. The `edges`/`pageInfo` connections, `exhausted`, `listId`
  and the parameter validators are gone. CLI `for-you list --newer-than` is
  an error naming the removal.

#### Feeds

- `feed.list(query)` returns `AutomationSummaryList`; `stop(id)` and
  `resume(id)` return the `Automation`, `delete(id)` returns `{}`, and
  `setVisibility(id, 'PUBLIC' | 'PRIVATE')` returns `AutomationVisibility`.
  `automation.list/stop/resume/delete/publish` return the same shapes.

#### Playbooks and Skillhub

- `playbooks.getByIds(ids)` returns `Playbook[]` (`[]` without a request for
  none); `listByOwner(owner, query)`, `listOwn(query)` and `trending(query)`
  return `PlaybookList` pages; `get({ id } | { ref })` is `null` only on 404
  (403 is thrown); new `getBySlug(owner, slug)`.
  `setVisibility({ name, visibility })` is `update(id, PlaybookPatch)` (the
  CLI keeps `set-visibility --name` and adds `--confirm-end-paid-renewals`).
  The agent-friendly `url`, `ref` and per-row `cursor` members are gone
  (`playbookUrl()` builds the web URL).
- `playbookSkills.list(query)` and `tags(query)` return one page, `get(id)`
  the `SkillDetail`, `file(id, path)` the `SkillFile`; the CLI reads every
  page. `parsePlaybookSkillId()` returns `{ owner, name }`.
- Keyless discovery moved to `client.v1.playbooks` (`trending`, `getByIds`,
  `listByOwner`, `get`) and `client.v1.playbookSkills` (`list`, `tags`,
  `get`, `file`) with their 0.x types; the CLI uses them when no API key is
  configured.

#### Release, comments, remix and SDK docs

- `release.feed(PublishAutomationBody)` returns `AutomationVersion` (no
  `feed_path`); `playbookDraft(NewDraft)` returns `Draft`;
  `playbook(playbookId, NewRelease)` returns `Release`. CLI `--feeds` takes
  `[{"automationId":"…","major":1}]`, and `--skill-id` an ID or
  `owner/name`.
- `comments.create(playbookId, NewComment)`, `pin(id)` and `unpin(id)`
  return the `Comment`. `remix.save(playbookId, parentIds)` returns the
  `Playbook`. `sdk.doc(name)`, `sdk.partitions(query)` (one page) and
  `sdk.partitionSummary(name)` return `SDKModule`, `SDKPartitionList` and
  `SDKPartitionDetail`.

#### Account

- `user.me()` returns `Me` (`planTier`, `messagingBindings`,
  `preferredMessagingApp`, `toolkitMinVersion`, `homePath`); CLI `whoami`
  and `user me` print it (`whoami` adds `_meta`). The `*_username`,
  `subscription_tier` and `active_im_provider` members are gone.
- `secrets.create` and `update({ name, value })` return the `Secret`
  (metadata), `list(query)` one `SecretList` page, `delete(secretId)` `{}`.
  CLI `secrets list` prints every page as `{items, nextPageToken: null}`;
  `secrets delete --name` finds the ID.
- `serviceAccount.create({ displayName })`, `list(query)`, `delete(id)`,
  `grant(id, { path, permission })` (`READ`, `WRITE`, `IMPORT`) and
  `revoke(id, grantId)` return `ServiceAccount`, `ServiceAccountList`,
  `ServiceAccountGrant` and `{}`.
- `feedback.submit(SubmitFeedbackRequest)` returns `Feedback`
  (`notionPageId`, `notionUrl` may be null); enums are upper case.

#### Notifications and alerts

- `notificationPreferences.get()` (was `list()`) and `update(patch)` use
  `NotificationPreferences` (`sessionCompleted`, null for the default); the
  `{key, enabled}` settings are gone. `alerts.preferences()` and
  `updatePreferences(patch)` (was `updatePreference`) return the same.
- `notifications.list(query)` reads `/me/notification-deliveries` by
  `automationId` (`NotificationDeliveryList`, statuses upper case), and so
  does `alerts.history(query)` (was `historyAutomation`). CLI
  `alert history --automation-id` uses it; `--automation owner/name` and
  `notification-history list-feed` keep `client.v1`. `--since` takes an RFC
  3339 time on both (it was Unix seconds).
- `subscriptions.followPlaybook` and `unfollowPlaybook(playbookId)` return
  `PlaybookFollow`, `follows(query)` and `list(query)` their pages,
  `subscribeBatch({ automationIds, channelId })` the `SubscribeResponse`,
  `unsubscribe(id)` and `unsubscribeBatch(automationIds)` the removed
  destinations. `alerts` delegates with the same shapes. CLI `alert list`
  reads the `NotificationSubscription` fields.
- `channelGroupSubscriptions.getGroupChatHistory(query)` takes
  `{ app, remoteChat, from, to }` (RFC 3339) and returns `GroupChatHistory`.

#### Files

- `fs.read({ path }, { range })` returns `{ data, contentType, contentRange }`
  (raw bytes; a file over 32 MiB needs a range);
  `write({ path, mode, mkdirParents }, bytes | string)` replaces `write`
  and `rawWrite` and returns `WriteResult`; `stat`, `readdir` and
  `readlink` return `FileInfo` (`sizeBytes`, `updatedAt`, `isDirectory`,
  `contentType`), `DirectoryListing` and `Symlink`; the other changes take
  the camelCase request bodies and return `{}`. CLI `fs read` prints UTF-8
  files as text.

#### Cronjobs and schedules

- `deploy.create(CreateCronjobBody)` (`entryPath`, `cronExpression`,
  `argsJson` as written, `runAsAccountId`), `update(id, UpdateCronjobBody)`
  (merge patch; `runAsAccountId: null` runs as the owner),
  `get`, `delete`, `pause`, `resume(id)` and `list(query)` return the
  `Cronjob` (absolute `entryPath`, upper-case `status`) and its pages;
  `trigger(id)` returns `{ dispatchId }`; `listRuns(id, query)` returns the
  `CronjobRunList` page and the stats are `runStats(id)`; `getRunStatus` is
  `getDispatch(dispatchId)` (`CronjobDispatch`, states `QUEUED`,
  `SUCCEEDED`, ...); `getRunLogs(runId)`. CLI: new `deploy run-stats`;
  `run-logs` needs only `--run-id`; `run-status --workflow-run-id` takes the
  `dispatchId`.
- `schedules`: the Channel schedules are `list` and `put(channelId, ...)`
  and `pause`, `resume`, `delete(scheduleId)`; the Session Inbox ones
  `listSession`, `putSession`, `pauseSession`, `resumeSession` and
  `deleteSession(id)`. They take `PutScheduleBody`
  (`rule: {kind: AT|EVERY|CRON, ...}`, `message`, `endsAt`) and return
  `Schedule` and `SessionSchedule`. The CLI keeps `--after`, `--every`,
  `--at`, `--cron` and `--name`.

#### Automations

- `automation.inspect(id)` returns the `Automation`,
  `update(id, PublishVersionBody)` the `AutomationVersion`,
  `delivery.get(id)` the `AutomationDelivery` and
  `delivery.update(id, DeliveryPatch)` the `Automation`. `stop`, `resume`
  and `delete` take the Automation ID (were `{ id }`), as `feed` does.
- The agent CLI's `automation pause`, `resume`, `update` and `delete`
  print `{ automationId, cronjobId, automation, producer }` with the
  `/api/v2` objects they changed (were `automation_id`, `cronjob_id` and a
  lower-case `status`); `delete` prints the IDs only.

#### Follows

- `follows.watchlist(query)` returns the `FollowedAssetList` page (the size
  is `followCounts()`), `followAssets(assetIds)` and
  `unfollowAssets(assetIds)` the `FollowAssetsResponse`;
  `searchProfiles(query)` and `profiles(query)` return `ProfileList` pages,
  `followProfile` and `unfollowProfile(profileId)` the `ProfileFollow`.
  `addToWatchlist` and `removeFromWatchlist` by ticker are gone: CLI
  `markets watchlist add|remove` resolves the tickers and refuses an
  unknown one before writing.
- `follows.theses(query)` reads `GET /me/followed-profiles/thesis-updates`, a
  sync list (`FollowedThesisUpdateSyncList`): each item is the Update (a
  `ThesisVersion`) with its `author`; page with `pageToken` while
  `nextPageToken` is set, and keep the last page's `nextSyncToken` to send as
  `syncToken` next time (was `{cursor, first}` and the `/api/v1` page
  `{items, next_cursor, has_more}`). CLI `people follows theses` takes
  `--cursor <nextPageToken>` and `--sync-token <nextSyncToken>`. The
  `FollowingThesesParams`, `FollowingThesesPage`, `FollowingThesisItem` and
  `FollowingThesisAuthor` types are gone.
