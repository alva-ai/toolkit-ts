# docs(cli): describe an accepted proposal as a trade, not a rebalance Update

Local record. Primary: alva-backend
`docs/changelogs/2026-12-10-thesis-trade-book.md`; B/F/D/R IDs refer to it.

## 1. Background and current state

`alva thesis trade-mode` and `alva thesis proposals` help, and the
`getTradeMode` doc comment, say that auto and yolo "publish" a rebalance and
that accepting a proposal "publishes the rebalance Update".

## 2. Behavior

B1 of the primary record: an executed proposal is a trade that publishes no
Update; only an Update that changes a traded position moves it (D14).

## 3. Decision

Text only. The CLI's requests and output do not change.

## 4. Change

`src/cli/agentHelp.ts`, `src/cli/dispatch.ts`, `src/resources/theses.ts`.

## 5. Verification

`npm ci --ignore-scripts` (no git hook written), then `npm run typecheck`,
`npx vitest run test/cli/theses.test.ts test/resources/theses.test.ts
test/cli/agentCommandProfile.test.ts` (131 passed, 2 skipped), `npx eslint`
and `npx prettier --check` on the three files: all pass.

## 6. Human decisions

As in the primary record (2026-12-10).

## 7. Outcome

See section 5.

## 8. Remaining work

Ship with the next toolkit release after the Backend is on PRD.
