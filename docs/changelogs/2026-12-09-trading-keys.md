# feat(cli): `alva trading keys`, trading with a key the user authorized for a scheduled task

Primary record: alva-ai/alxd#19 ("CLI（agent）：REST `/api/v2`").

## 1. Background and Current State

- A user authorizes one scheduled task to trade by signing a trading key with
  a passkey; alxd stores it with the task as holder (`alva_agent`,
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
  | `trading keys orders list`    | `GET /me/trading-keys/{keyId}/orders?limit=`            |
  | `trading keys orders get`     | `GET /me/trading-keys/{keyId}/orders/{orderId}`         |
  | `trading keys orders cancel`  | `POST /me/trading-keys/{keyId}/orders/{orderId}/cancel` |

  Flags follow the existing `--<noun>-id` style: `--key-id`, `--account-id`
  (a TradingAccount Node ID), `--order-id`, `--order <json>` /
  `--order-file <path>` (terminal only, like `--body-file`),
  `--idempotency-key`, `--limit <1-500>`. Output is the route's JSON.

- D2 — Key selection without `--key-id` (#19): the run's only key; among
  several, the only one whose `accounts` include `--account-id`. Otherwise an
  AlvaError with `details.candidates` (`{id, accounts, expiresAt}`): no key
  is `NOT_FOUND`/`TRADING_KEY_NOT_FOUND`, no key of the account `NOT_FOUND`,
  several `INVALID_ARGUMENT`. Every page of keys is read. No current-key
  state.
- D3 — `place` and `cancel` require `--idempotency-key` (SDK: `idempotencyKey`
  required, `IDEMPOTENCY_KEY_REQUIRED` before sending). The transport's own
  retries (502/503/504, network, `IDEMPOTENCY_KEY_IN_USE`) reuse it. Help
  says: reuse the key to retry the same intended order, a new key for a new
  order.
- D4 — The order is checked only for shape before sending: one JSON object
  with exactly one member whose value is an object, no number outside
  JavaScript's safe range. alxd checks the fields. Every flag is checked
  before the first request.
- D5 — Refusals keep code, status and `reason`; the message says what to do
  and keeps the gateway's detail: `TRADING_KEY_NOT_FOUND` (ask the user to
  authorize this task in the Alva web app), `TRADING_NOT_ALLOWED` (only a
  scheduled task running as its owner can trade), `ORDER_REFUSED` (alxd's
  reason).
- D6 — SDK: `client.trading.keys` (`TradingKeysResource`, like
  `client.automation.delivery`) and `selectTradingKey`. Agent guide:
  `docs/agent-trading-keys.md`; embedded help has the workflow.

## 3. Decisions

- `trading keys ...` instead of `trading key`, `trading place`, `trading
orders`: `trading orders` is trex's, and the repo wants noun groups.
  `describe`, not `get`, because the route is alxd's DescribeTradingKey (what
  the key may trade), not the key record.
- The types are written by hand (`src/resources/tradingKeys.ts`) from alxd's
  proto with the /api/v2 rules #19 states, instead of hand-editing the
  vendored contract: the gateway has not published these routes. The seven
  routes are listed as `UNPUBLISHED` in test/openapi.test.ts, which fails
  once the contract has any of them; `fakeV2(..., { unpublished: true })`
  serves them in tests.

## 4. Gaps in #19 the gateway should settle

1. Response shapes are not pinned. The CLI assumes `GET /me/trading-keys` is
   an /api/v2 page (`{items, nextPageToken}`) and uses `items[].id`,
   `items[].accounts` (TradingAccount Node IDs, the same IDs as describe's
   `accountId` and the body's `accountId`) and `items[].expiresAt`. Other
   members follow alxd's field names (`reserved`, `sellQty`, `filledQty`).
2. Enum values: alxd's describe lists them lower-case (`buy`, `limit`), while
   a protojson TypedOrder takes enum names (`SIDE_BUY`, `ORDER_TYPE_LIMIT`).
   #19 renames describe's field names to lowerCamelCase but says nothing of
   values or of `typedOrderField` (`okx_spot` vs `okxSpot`). Agents are told
   to copy describe, so describe must list exactly what the body accepts.
3. Times: alxd has Unix seconds (`expires_at`, `created_at`, `revoked_at`);
   /api/v2 writes RFC 3339. The REST form is not stated.
4. `GET .../orders?limit=` differs from the /api/v2 `pageSize`/`pageToken`
   lists; the CLI sends `limit`.
5. Cancel: #19 marks it `DedupedByBackend()`, but alxd's CancelOrderRequest
   has no idempotency key, and only place is said to require the header.
   The CLI requires it for both.
6. The same key with a different order: is it the gateway's
   `IDEMPOTENCY_KEY_REUSED`, or an alxd refusal (and which reason)?
7. Preview is a `Safe()` POST; the SDK sends a fresh Idempotency-Key on every
   POST, which the route should accept.
8. Problem codes and statuses for the three reasons are not stated; the CLI
   keys on `reason` only.

## 5. Verification

- `npm run lint`, `npm run format:check`, `npm run typecheck`, `npm test`,
  `npm run build`.
- test/resources/tradingKeys.test.ts: each route's method, path, query, body
  and Idempotency-Key; a retry keeps the key; place/cancel without a key are
  refused before sending; refusal messages; every selection case.
- test/cli/tradingKeys.test.ts: terminal and embedded dispatch, selection by
  `--account-id`, `--order-file` (terminal only), usage errors before any
  request, candidates in the error, help text.

## 6. Follow-up

- When the gateway ships the routes: `openapi:sync`/`openapi:gen`, switch the
  types to `Schema<...>`, drop `UNPUBLISHED`, test on STG with a task the user
  authorized (#19 "STG 验收").
- Toolkit pin and Dispatch release in sdk-monorepo; the Alva skill's trading
  section points at `docs/agent-trading-keys.md`.
