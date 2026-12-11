# Body-less POST, PUT and PATCH say Content-Length: 0

## Problem

In ALPI, the trader's `alva automation pause` and `alva automation delete`
failed with HTTP 411 Length Required from the load balancer in front of the
API. Both send a POST without a body, such as a cronjob pause.

The jagent runtime's fetch, used by ALPI's alva tool and by `alva run`,
sends no Content-Length for an empty body. Node sends `Content-Length: 0`
on its own, so the local CLI worked.

## Behavior

- **B1** A POST, PUT or PATCH without a body sends `body: ''` and an
  explicit `Content-Length: 0` header. Other requests are unchanged.

Browsers drop the header as a forbidden one, and Node sends the same value
anyway.

## Verification

The runtime was checked on STG with `alva run`, on 2026-12-10.

Raw fetch probes, using both the global `fetch` and `net/http`:

| Request                                                   | Result |
| --------------------------------------------------------- | ------ |
| Body omitted                                              | 411    |
| `body: undefined`                                         | 411    |
| `body: ''`                                                | 411    |
| `Uint8Array(0)`                                           | 411    |
| Explicit `Content-Length: 0` header, with or without `''` | 200    |
| `{}` JSON body                                            | 200    |

Toolkit client bundled for `platform: 'browser'`, as dispatch is built:

- On main's client, `deploy.pause` got 411.
- On this branch, a test cronjob was created, paused, resumed and deleted.
- The test cronjob and files were removed afterwards.

Unit tests cover POST, PUT, PATCH, GET and DELETE, and a JSON body.
