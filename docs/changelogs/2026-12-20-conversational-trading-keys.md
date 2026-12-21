# feat(trading): trading keys in the user's own conversations, and managed holdings

Primary record: mono-meta
`docs/changelogs/2026-12-20-conversational-trading.md` (design PR
alva-ai/mono-meta#1259; D7 and D8 as revised on 2026-12-21). This is the
toolkit part, the toolkit row of §4.1: `describe` shows managed holdings,
and the agent guide and CLI help carry the conversation flow.

## 1. Problem

- Trading keys worked only in a scheduled task running as its owner. The
  record lets the user's own sandbox agent trade in the user's own
  conversations (an Alva channel or an IM direct chat; not group chats).
  Its runs get the fixed holder `alva_agent:sandbox` from the backend.
- The CLI's errors, help and agent guide said only scheduled tasks could
  trade. The sandbox ships only the package's `dist`, so the agent learns
  the flow from `alva trading keys --help` and the error messages, not from
  this repository's docs.
- Approvals reuse the sandbox's `RequestTradingKey` card (revised D7). Its
  `key_id` is alxd's `tk_…`, but the REST routes take TradingKey Node IDs
  (`trading_key_0…`), so `describe --key-id <key_id>` would be refused as
  "want a TradingKey id".
- v2 keys can manage existing holdings (`holdings`), and `describe` should
  show them once alxd and the gateway serve them.

## 2. Change

- **Conversation flow in `alva trading keys --help`** (the terminal help)
  and in `docs/agent-trading-keys.md`:
  1. Read the portfolio and plan the legs.
  2. Run `keys list`, `describe` each key covering a leg, and preview every
     leg. alxd's admission is the only test of whether a key covers a leg.
  3. If every leg passes, place sells first, then buys, read each order
     back, and report.
  4. Otherwise call `RequestTradingKey` for "your Alva Agent" with exactly
     the plan's accounts, cash and holdings and a short expiry. End the
     turn without placing anything.
  5. The user's next message resumes. Before any preview or placement,
     `describe --key-id <key_id>` must show the key. `TRADING_KEY_NOT_FOUND`
     means it is not signed yet: place nothing and remind the user to sign
     the card already shown. `RequestTradingKey` makes a new key on every
     call, so it is called again only after that card's key expired (or for
     a different plan); otherwise two signed cards would be two keys. Then
     preview against the key as signed, place sells first, then buys, and
     report.

  The help and guide also say:
  - The passkey signature is the only confirmation. Never claim an order
    before `orders get` shows it.
  - A failed leg stops the legs after it, and an unclear result is retried
    with the same `--key-id` and idempotency key.
  - Group chats cannot trade.
  - The guide covers F1–F7 and keeps the scheduled-task flow.

- **Messages.** `TRADING_KEY_NOT_FOUND`, `TRADING_NOT_ALLOWED` and the
  key-selection errors now cover both places trading works, and point a
  conversation at `RequestTradingKey`. The embedded (ALPI) agent help,
  README and CHANGELOG are updated to match.
- **`TradingKey.holdings?: TradingKeyHolding[]`**, with `accountId`, `pair`
  and `quantity`, spelled like `TradingKeyPosition`. It also applies to
  `TradingKeyDescription.key` and `TradingKeyList.items`. The CLI already
  passes the JSON through, so `describe` and `list` show holdings once the
  API returns them.
- **`--key-id` takes alxd's `tk_…` id.** The id is sent as its REST ID,
  encoded as the gateway's `pkg/v2/nodeid` does, and outputs and
  `details.keyId` carry the REST ID (`tradingKeyRestId`, exported). Any
  other value is sent as before. This is a separate commit, so it can be
  dropped if the card gives the agent the REST ID instead.
- **Dropped:** `alva trading keys request`, the approval-link generator from
  the first version of this PR. The revised D7 removed it in favor of the
  `RequestTradingKey` card.

## 3. Verification

| Command                | Result                           |
| ---------------------- | -------------------------------- |
| `npm run lint`         | ok                               |
| `npm run format:check` | ok                               |
| `npm run typecheck`    | ok                               |
| `npm test`             | 83 files; 1552 passed, 2 skipped |
| `npm run build`        | ok                               |

The tests:

- `test/resources/tradingKeys.test.ts` and `test/cli/tradingKeys.test.ts`
  check the new refusal messages.
- `describe` shows `holdings` through both the terminal and the embedded
  dispatcher.
- `tradingKeyRestId` matches the gateway's own Go encoder: `nodeid.Encode`
  run on `tk_aaaqeayeaudaocajbifqydiob4` produces the expected value. With
  a `tk_` `--key-id`, `describe` and `orders place` send and print the REST
  ID, in both dispatchers.
- `alva trading keys --help` contains the conversation flow.
- An unsigned card is never requested again before its key expired: the
  help, the `TRADING_KEY_NOT_FOUND` explanation and the no-key selection
  message say to remind the user to sign the card already shown, and every
  "RequestTradingKey again" is limited to "only after that card's key
  expired" (`RequestTradingKey` makes a new key on every call, so a second
  signed card would be a second key).

Falsifiability: each key line was reverted and the matching tests were
re-run.

| Behavior                      | Mutation                                                                    | Result       |
| ----------------------------- | --------------------------------------------------------------------------- | ------------ |
| `tk_` sent as the REST ID     | `--key-id` sent as given                                                    | 2 tests fail |
| REST ID encoding              | Crockford alphabet swapped for RFC 4648                                     | 3 tests fail |
| Conversation flow in the help | the RequestTradingKey step removed                                          | 1 test fails |
| Conversation refusal messages | `TRADING_NOT_ALLOWED` text reverted to main                                 | 7 tests fail |
| Unsigned card                 | help says "ask again for the same key"                                      | 1 test fails |
| Unsigned card                 | refusal says "ask the user again to sign that same key (RequestTradingKey)" | 1 test fails |
| Unsigned card                 | refusal says "call RequestTradingKey again now"                             | 1 test fails |
| Unsigned card                 | no-key message drops the reminder                                           | 1 test fails |

`describe` showing holdings is a passthrough: the CLI prints the API's JSON
as it is. Its test pins that contract, but there is no line to revert.

## 4. Open questions

- The REST spelling of `holdings` is not served yet. If the gateway spells
  it differently from `{accountId, pair, quantity}`, the next
  `openapi:sync` replaces the type.

## 5. Release

This PR has no version bump. A later version-bump PR, tag and npm publish
ship it, following the repository's flow (README, AGENTS.md). After that,
the sdk-monorepo Toolkit/Dispatch pin and the sandbox pin are bumped
(record §4.6). Nothing is published here.
