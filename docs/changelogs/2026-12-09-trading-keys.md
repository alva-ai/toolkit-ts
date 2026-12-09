# feat(cli): `alva trading keys`, trading with a key the user authorized for a scheduled task

Primary record: alva-ai/alxd#19 ("CLI（agent）：REST `/api/v2`").

## 1. Background and Current State

- A user authorizes one scheduled task to trade by signing a trading key with
  a passkey; alxd stores it with the task as holder (`ALVA_AGENT`,
  `cronjob.<id>`) and checks every order against it. The gateway derives the
  holder from the run's execution token and forwards; it serves the CLI
  routes below once Jaxon implements them (not live yet).
- `alva trading` already holds trex trading (`accounts`, `orders
--account-id`, `execute`, ...), and `client.trading` is trex's
  `TradingResource`. `alva trading orders` and `client.trading.orders()` are
  taken.
- Types come from the gateway's OpenAPI document (`openapi/`,
  `npm run openapi:gen`); test/openapi.test.ts requires every `/api/v2` call
  site in `src/` to be in it.

## 2. Behavior

- D1 — Commands, the same paths in the terminal and embedded catalogs
  (AGENTS.md: resource-shaped subcommands, not `trading place`):

  | Command                       | Route                                                   |
  | ----------------------------- | ------------------------------------------------------- |
  | `trading keys list`           | `GET /me/trading-keys`                                  |
  | `trading keys describe`       | `GET /me/trading-keys/{keyId}`                          |
  | `trading keys orders preview` | `POST /me/trading-keys/{keyId}/order-previews`          |
  | `trading keys orders place`   | `POST /me/trading-keys/{keyId}/orders`                  |
  | `trading keys orders list`    | `GET /me/trading-keys/{keyId}/orders?pageSize=`         |
  | `trading keys orders get`     | `GET /me/trading-keys/{keyId}/orders/{orderId}`         |
  | `trading keys orders cancel`  | `POST /me/trading-keys/{keyId}/orders/{orderId}/cancel` |

  Flags follow the existing `--<noun>-id` style: `--key-id`, `--account-id`
  (a TradingAccount Node ID), `--order-id`, `--order <json>` /
  `--order-file <path>` (terminal only, like `--body-file`),
  `--idempotency-key`, `--limit <1-500>` (sent as `pageSize`, like
  `markets watchlist list --limit` and the trex `trading orders --limit`).
  Output is the route's JSON; preview, place and cancel add the `keyId`
  they used.

- D2 — Keys (#19 "CLI 选 key"). `place` and `cancel` require `--key-id`
  (SDK: `placeOrder`/`cancelOrder` require `keyId`) and never select one:
  alxd dedupes an order per (key, idempotency key), so a retry that
  selected another key (the user replaced it in between) could place a
  second order. Without it they are refused before any request with an
  `INVALID_ARGUMENT` AlvaError (`invalidParams` `--key-id`; the terminal
  writes it as the usual JSON on stderr), telling the agent to take
  `keyId` from `keys describe` (`key.id`) and save it with the idempotency
  key. Describe, preview and the order reads may select: the run's only key;
  among several, the only one whose `accounts` include `--account-id`.
  Otherwise an AlvaError with `details.candidates` (`{id, accounts,
expiresAt}`): no key is `NOT_FOUND`/`TRADING_KEY_NOT_FOUND`, no key of the
  account `NOT_FOUND`, several `INVALID_ARGUMENT`. The key list is one
  page; every page is read anyway. No current-key state. Every SDK error of
  a call given a key, its own checks (auth, path segments, idempotency key)
  included, carries it in `details.keyId`; a CLI flag refused before any
  request does not (nothing was sent).
- D3 — `place` and `cancel` require `--idempotency-key` (SDK: `idempotencyKey`
  required, `IDEMPOTENCY_KEY_REQUIRED` before sending). The transport's own
  retries (502/503/504, network, `IDEMPOTENCY_KEY_IN_USE`) reuse it. Help
  says: a decision ID the agent generates and saves before placing (or the
  run's ID plus the order's index), reused only to retry that exact order;
  a new key for a new order. Not task, date, pair and side: a task trading
  one pair twice a day would collide. Preview sends the transport's
  generated key, which the gateway ignores on a `Safe()` route.
- D4 — The order is checked only for shape before sending: one JSON object
  with exactly one member whose value is an object, no member named twice
  at any depth (read from the text with names unescaped, since JSON.parse
  keeps the last duplicate silently: `{"baseQty":"0.001","baseQty":"1"}`
  would send `"1"`), no number outside JavaScript's safe range. alxd checks
  the fields. Every flag is checked
  before the first request. The order is protojson, and `describe` lists
  exactly its spellings (`okxSpot`, `baseQty`, `SIDE_BUY`); help, README and
  the agent guide tell the agent to copy them.
- D5 — Refusals keep code, status and `reason`; the message says what to do
  for the call that failed and keeps the gateway's detail:
  `TRADING_KEY_NOT_FOUND` (404, ask the user to authorize this task in the
  Alva web app or App), `TRADING_NOT_ALLOWED` (403, only a scheduled task
  running as its owner can trade), `ORDER_REFUSED` (place: fix the order
  and place it with a new key; preview: fix it and preview again, do not
  place; cancel: see below; a read: nothing changed),
  `IDEMPOTENCY_KEY_REUSED` (422, place: a new or changed order needs a new
  key; cancel: cancel with a new key). Only place is ever told to place;
  the guide's refusal table has one row per command for `ORDER_REFUSED`.
  Every refusal of a cancel, whatever the reason, adds: never place a new
  order to replace a failed cancel; read the order
  (`orders get`) first. Only `reason` is matched.
- D6 — SDK: `client.trading.keys` (`TradingKeysResource`, like
  `client.automation.delivery`) and `selectTradingKey`. Agent guide:
  `docs/agent-trading-keys.md`; embedded help has the workflow.

## 3. Decisions

- `trading keys ...` instead of `trading key`, `trading place`, `trading
orders`: `trading orders` is trex's, and the repo wants noun groups.
  `describe`, not `get`, because the route is alxd's DescribeTradingKey (what
  the key may trade), not the key record.
- The types were first written by hand (`src/resources/tradingKeys.ts`) from
  alxd's proto with the /api/v2 rules #19 states, because the gateway had
  not published these routes. Since `2026-12-09-trading-contract-types.md`,
  they are the contract's `Schema<...>`, except the typed order.

## 4. Questions settled in #19

The first draft of this PR listed eight gaps; #19's CLI section now decides
them, and the code follows:

1. Lists are `{items, nextPageToken}`. The key list is one page. A key has
   the fields of GraphQL's `TradingKey` (`holder`, `reservedUsd`, ...);
   `accounts` are TradingAccount Node IDs, the same IDs as describe's and
   the body's `accountId`. Keys, positions and orders use GraphQL's field
   names and UPPER-case enum values; references are `<name>Id` Node IDs;
   only the order payload (`order`, `request`) is protojson.
2. `describe` and the order body share one spelling: `typedOrderField` in
   lowerCamelCase (`okxSpot`), field names in lowerCamelCase, enum values as
   protojson full names (`SIDE_BUY`). alxd adds them to DescribeTradingKey
   and the gateway outputs only them.
3. Times are RFC 3339 in REST.
4. The order list takes `pageSize` (default 100, at most 500), newest first,
   with no next page in v1.
5. Cancel is `Trades()` + `Recomputable()` with `Idempotency-Key` required;
   cancelling again returns the order's current state.
6. The same Idempotency-Key with a different order is 422,
   `IDEMPOTENCY_KEY_REUSED` (matched by `reason`, not status).
7. Preview is `Safe()`; the gateway ignores its Idempotency-Key.
8. `TRADING_KEY_NOT_FOUND` 404, `TRADING_NOT_ALLOWED` 403, `ORDER_REFUSED`
   409 (`PermissionDenied`/`FailedPrecondition`; `InvalidArgument` is plain
   400), `IDEMPOTENCY_KEY_REUSED` 422.
9. Aligned to `alva-gateway#1632` `openapi.json`: `TradingKeyDescription`
   carries top-level `id` (equals `key.id`), `TradingKey` carries
   `sellQuantities`, `TradingHolderType` includes `UNKNOWN`, and nullable
   fields (`externalAccount`, `reason`, `oneOf`, decimals/timestamps) are
   typed `| null`.

#19 then settled the shapes the second commit still assumed:

- `holder` is `{type, ref, automationId}`; `automationId` is set when the
  holder is an automation.
- A position is `{accountId, pair, quantity, averagePrice}`.
- An order is `{id, keyId, accountId, pair, side, effect, quantity,
filledQuantity, filledNotional, status, error, createdAt, request}`: `side`
  `BUY`/`SELL`, `effect` `OPEN`/`CLOSE`, and `status` an open enum
  (`SUBMITTING` ... `UNKNOWN`). The type was `TradingOrderStatus | string`,
  nothing validates it, and the CLI prints the value as it comes. Since
  `2026-12-09-trading-contract-types.md` the type is the contract's closed
  enum: the gateway answers a status it does not know as `UNKNOWN`.

Not named by #19, so assumed: a preview's `effect` is `OPEN`/`CLOSE` like
an order's. The describe members that are not order spellings (`product`,
`type`, `role`) keep alxd's words.

## 5. Review fixes (Codex astra)

Round 1, on b4619f0:

- Blocking: a retry without `--key-id` could land on another key (D2).
- Blocking: a refused cancel told the agent to place a new order (D5).
- Should-fix: duplicate JSON members were resolved silently (D4).
- Should-fix: the idempotency-key recipe `<task>-<date>-<pair>-<side>`
  collided between two orders of one day (D3).
- Optional: the ambiguity test now has a third key outside the account and
  asserts exactly the two candidates.

Round 2, on 8c0f7b4:

- Blocking: the round-1 recovery (a stderr warning for an auto-selected
  `place`, `details.keyId` on errors) never reaches a scheduled agent: the
  embedded `@alva/toolkit-dispatch` adapter (sdk-monorepo) drops stderr and
  strips `details`. Fixed by #19's decision instead: `place` and `cancel`
  require `--key-id` (D2), and the warning is gone. An entry-point test
  runs `alva` and checks that a failed `place` leaves stderr one JSON
  document (`JSON.parse` accepts it) with `details.keyId`.
- Should-fix: the guide's refusal table told a refused preview to place;
  preview has its own row, and only place is told to place (D5).
- Should-fix: errors from a call's own checks (`cancelOrder(key, ".")`,
  the idempotency-key and auth checks) ran outside the error boundary and
  lacked `details.keyId`; they now run inside it.

Round 3, on c82a52f (nothing blocking):

- Should-fix: a missing `--key-id` on `place`/`cancel` was a usage error,
  which the terminal writes as prose and help; it is now an
  `INVALID_ARGUMENT` AlvaError written as JSON (entry-point test).
- Should-fix: the preview refusal ended "place only an order whose
  preview succeeds", against "do not place"; it now ends "fix the order and
  preview it again."
- Optional: README, guide and help now promise `details.keyId` only on
  errors from the request or the SDK's checks, not on a CLI flag refused
  before any request.

## 6. Verification

- `npm run lint`, `npm run format:check`, `npm run typecheck`, `npm test`,
  `npm run build`.
- test/resources/tradingKeys.test.ts: each route's method, path, query
  (`pageSize`), body and Idempotency-Key; a retry keeps the key;
  place/cancel without a key ID or an idempotency key are refused before
  sending; each call with each refusal reason (reason, status, code,
  detail, `details.keyId`), and each call's own message (place, preview,
  cancel, reads); `details.keyId` on the call's own checks
  (`cancelOrder(key, ".")`, no credentials); every selection case, with
  only the covering keys as candidates.
- test/cli/tradingKeys.test.ts: terminal and embedded dispatch; preview
  selecting by `--account-id` with the `keyId` in the output; `place` and
  `cancel` without `--key-id` refused with no request; errors naming the
  key; a retry with the `keyId` saved from `describe` going to the same
  route after the run's keys changed, without listing keys; duplicate
  members (inline, file, nested, escaped) refused with no request;
  `--order-file` (terminal only); usage errors before any request;
  candidates in the error; an unknown order `status` passed through; the
  `IDEMPOTENCY_KEY_REUSED` message; help text (only place is told to
  place).
- test/cli/tradingKeysEntry.test.ts: `alva` run in-process; a refused
  `place` leaves stdout empty and stderr one JSON document with
  `details.keyId`; `place` and `cancel` without `--key-id` leave stderr one
  JSON `INVALID_ARGUMENT` document naming `--key-id`, with no request.

## 7. Follow-up

- Done (`2026-12-09-trading-contract-types.md`): `openapi:sync`/`openapi:gen`,
  the types switched to `Schema<...>`, and `UNPUBLISHED` removed. Still open:
  a test on STG with a task the user authorized (#19 "STG 验收").
- Toolkit pin and Dispatch release in sdk-monorepo; the Alva skill's trading
  section points at `docs/agent-trading-keys.md`.
