# feat(trading): leverage and stops of trading keys

alxd opens perpetuals at up to 3x on isolated margin and keeps a stop on a
position; the gateway passes both on (alva-gateway#1819). The CLI and SDK had
no way to say either.

- `trading keys orders preview|place --leverage <1-3>`; left out is 1x, and
  the field is then not sent.
- `trading keys stops set|remove`, both needing `--key-id`. `set` without
  `--stop-price` is refused, never read as a removal.
- The help tells the agent to use more than 1x only when the user asked for
  leverage, and that a position is protected only once `stop.price` shows.
- `openapi/` takes only what #1819 changes. The gateway's document has moved in
  other places since the last sync; that is left for its own change.

Known limit: a stop change has no request id at alxd, so a late retry of an
older change can undo a newer one. The help says to make one at a time.

Rollout: after alva-gateway#1819 is deployed; then the Toolkit submodule and
Dispatch in sdk-monorepo, which the sandbox agent uses. alxd refuses leverage
above 1x and stops while its switches are off.
