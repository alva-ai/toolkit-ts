# fix(cli): name `--account-id` when `alva broker` gets the account wrong

## 1. Background and Current State

- D31 (`2026-11-20-toolkit-1.0-v2-resources.md`, B7): a broker invocation
  names its account with `accountId`, the BrokerAccount ID that
  `alva trading accounts` lists; `alva broker --account-id` becomes it. The
  gateway (`alva-gateway` `pkg/v2/api/portfolio/broker.go`) refuses argv
  `--account`, the `accounts` command and an `account` member of a `--stdin`
  intent with 400 `invalid request body` and `invalidParams`.
- trex keeps `--account <local>` in its own grammar: the gateway appends it
  from `accountId`, and `/api/v1/broker/invoke` still passes it. So
  `alva broker describe` and trex's rejection messages print `--account <id>`
  and `alva broker accounts`.
- `handleBroker` turned every failed request into
  `{status:"error", reason:{code:"network", message}}`, exit 2, with only the
  problem's `detail` (`invalid request body`): the `invalidParams` were lost.

## 2. Problem Model and End-to-End Behavior

PRD 2026-12-02 (sandbox Toolkit CLI 1.1.0, infra-gitops#15379): from 14:51Z
every `alva broker` call that named `--account` (and `alva broker accounts`)
printed `{"code":"network","message":"invalid request body"}` with exit 2.
The agents followed `describe` and the Skill (`--account <trex account id>`),
saw an unknown-outcome network error and retried (QA Alpaca paper orders
14:51–14:59Z, 25 × 400; a user's scheduled IBKR refresh 21:15Z, 4 × 400).

- B1 — `--account`, `--account=`, `accounts` and a `--stdin` intent with an
  `account` member (any case) are refused before sending, as a `rejected`
  envelope (`invalid_args`, exit 1) whose message names
  `--account-id <BrokerAccount ID>` and `alva trading accounts`.
- B2 — A 400 from the invocation is `rejected` (`invalid_args`, exit 1): the
  command never ran. The message lists every invalid parameter; the reason
  carries `invalidParams`, with the gateway's account refusals replaced by
  the CLI form (`accountId` is shown as `--account-id`).
- B3 — Any other failure stays `error`/`network`, exit 2 (the outcome may be
  unknown); an HTTP problem adds `httpStatus`, `problemCode`, and
  `problemReason`/`requiredPermission` when present.
- B4 — `describe` prints the caller grammar: `--account <id>` →
  `--account-id <BrokerAccount ID>`, flag `account` → `account-id`,
  `alva broker accounts` → `alva trading accounts`, and no `accounts`
  command. A `rejected` envelope's `reason.message` gets the same rewrite.
  Other envelopes (venue payloads) are untouched.
- Non-goals: accepting `--account` as an alias (D31 makes replaced flags
  errors that name the replacement); trex's grammar; the gateway.

## 3. Decision

The boundary between trex's grammar and the caller's is the Toolkit, which
already owns the `--account-id` → `accountId` lift and the embedded
describe projection. Changing trex's `describe` would break the gateway's
`--account <local>` and `/api/v1/broker/invoke`.

## 4. Verification

- `npm run lint`, `npm run typecheck`, `npm run format:check`, `npm test`
  (77 files, 1,400 tests).
- `test/cli/trading.test.ts`: B1 (argv, `=`, `accounts`, embedded stdin),
  B2 (gateway problem with two params), B3 (403 keeps exit 2 with the problem;
  a transport failure stays bare), B4 (describe and rejection rewrite; a venue
  payload is unchanged). `test/cli.test.ts`'s live stdin mint fixture no
  longer names `account`, which the gateway refuses.
