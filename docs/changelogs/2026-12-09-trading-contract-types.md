# feat(sdk): trading-key types from the /api/v2 contract

Local record. Primary record: alva-gateway
`docs/changelogs/2026-12-09-alxd-web-trading.md`
(https://github.com/alva-ai/alva-gateway/pull/1632). Follows
`2026-12-09-trading-keys.md` (#249), section 7.

## What changed

- `openapi/alva-platform-v2.json` is alva-gateway `3c29215`'s
  `pkg/v2/api/openapi/openapi.json`, copied unchanged by `openapi:sync`.
  `src/generated/platform-v2.ts` is regenerated from it.
- `src/resources/tradingKeys.ts`: the trading types are now aliases of the
  contract's schemas (`TradingKey`, `TradingKeyDescription`, `TradingOrder`
  and the rest). Their exported names stay the same.
- The typed order itself stays hand-written. The contract types `order` and
  `request` as any JSON value (an alxd `TypedOrder` in protojson), so
  `TradingTypedOrder` comes from alxd's proto, and it replaces `order`/`request`
  in `TradingOrderRequest`, `TradingOrderPreview` and `TradingOrder`.
  `TradingOrderRequest.order` stays required. The contract marks it optional
  only because the gateway's generator treats every slice as optional, and
  `jsontext.Value` is a byte slice.
- `TradingHolderType` and `TradingOrderStatus` are the contract's closed enums.
  They no longer accept any string: the gateway answers a value it does not
  know as `UNKNOWN`.
- Tests:
  - `UNPUBLISHED` (test/openapi.test.ts) and `fakeV2`'s `unpublished` option
    are removed, so trading request bodies are now checked against the
    contract.
  - `TRADING_FIXTURES` joins test/fixturesV2.test.ts, so the trading fixtures
    are checked too.
  - The sync also changed the contract outside trading: `ThesisVersion` lost
    `title`, `RebalanceProposal` gained `review` and condition
    `evidence`/`figures`/`observedBarAt`, and `ReturnPreview` gained
    `research`. The three fixtures this broke now follow the contract.
    `src/` reads none of the removed fields.

## Verification

- `npx tsc --noEmit`, `npx eslint .`, `npx prettier --check .`,
  `npm run build`: clean.
- `npx vitest run`: 81 files, 1508 passed, 2 skipped.
- Mutation checks: adding `allowShort` to the trading-key fixture fails
  test/fixturesV2.test.ts (`TradingKeyList.items[0].allowShort: not in the
schema`). Adding `clientOrderId` to the placed order's body fails 11
  trading tests (`the contract refuses the request body`).
