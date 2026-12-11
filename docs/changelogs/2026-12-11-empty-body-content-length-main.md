# Body-less POST, PUT and PATCH say Content-Length: 0 (port of #256 to 1.x)

## Problem

Toolkit 0.39.1 fixed this in #256 (`20f9e69`), but only on the 0.x line;
main (1.x) still sends a body-less POST, PUT or PATCH with `body: undefined`.
The jagent runtime's fetch, used by ALPI's alva tool and by `alva run`,
sends no Content-Length for an empty body, and the load balancer in front of
the API answers 411 Length Required.

That breaks, inside ALPI with Dispatch 3.x, every body-less write such as
`automation stop|resume`, `deploy pause|resume` and `cronjobs/{id}/pause`.
That includes the monitors the Thesis Trader will create and stop. The local
Node CLI is unaffected, because Node sends `Content-Length: 0` on its own.

## Behavior

- **B1** A POST, PUT or PATCH without a body sends `body: ''` and an explicit
  `Content-Length: 0` header (`src/client.ts` `_send`, shared by /api/v1 and
  /api/v2). Other requests are unchanged.

Browsers drop the header as a forbidden one, and Node sends the same value
anyway.

## Verification

- Unit tests cover POST, PUT and PATCH on /api/v1, POST on /api/v2, GET,
  DELETE, and a JSON body. Four of them fail without the fix.
- `test/fakeV2.ts` treats the empty body as no body.
- Full suite passes (1516, 2 skipped). Typecheck, lint and format:check are
  clean.
- The runtime behaviour (411 without the header, 200 with it) was probed on
  STG on 2026-12-10 for #256. It is checked again through Dispatch after
  release.
