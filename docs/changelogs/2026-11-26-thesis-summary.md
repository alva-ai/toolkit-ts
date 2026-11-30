# feat(thesis): a Thesis is named by its Alva-generated summary; drop `--title`

Redone on Toolkit 1.0 (#215): the SDK calls `/api/v2` and returns the
generated OpenAPI shapes, so the earlier `/api/v1` work of this change (a
normalized `Thesis.summary`, publication reads selecting `summary`, dropping
`title` from v1 responses, the archive title round-trip) is obsolete and was
not ported.

## Product rule

- A Thesis has no title. It is named by its current Update's `summary`
  (`currentVersion.summary`), the one-line name shown on the Thesis card next
  to the author.
- Alva always generates the summary after publication; no client sets it.
  After an Update that changes the body it may be empty briefly while Alva
  regenerates it.
- On `/api/v2`, `title` on `NewThesis` / `ThesisUpdate` is deprecated and
  ignored, and alva-ai/alva-gateway#1561 removes `summary` from both inputs
  (sending it is a 400 `unknown member`).

## Change

- CLI `thesis create` / `thesis update`, terminal and embedded: `--title` is
  removed, so passing it is the parser's unsupported-flag usage error before
  any request; `--summary` is not accepted either. Neither body sends `title`
  (create used to send `title: ""`, update `title` when given).
- Terminal help and agent help: a Thesis has no title and is named by the
  summary Alva generates after publication, which cannot be set and may be
  empty briefly after a body change. The ThesisVersion output lists `summary`
  instead of `title`; the 500-byte title limit and "omitted title carries
  over" are gone.
- SDK: `theses.create` / `theses.update` pass the caller's body through and
  add no `title` or `summary`; their docs say to leave both out. The generated
  `Schema<'NewThesis'>` / `Schema<'ThesisUpdate'>` still list them until the
  vendored contract is synced from a Gateway that has #1561.
- `thesis` output is the `/api/v2` JSON; there is no human Thesis printer that
  names a Thesis, so no printer changed.
- CHANGELOG.md (1.0.0, Theses) records the removed `--title`.

## Rollout

- Backend alva-ai/alva-backend#3996 is merged.
- Gateway alva-ai/alva-gateway#1561 ships before or with this release. The
  CLI sends neither member, so it works against Gateways with or without
  #1561.
- The embedded Dispatch (ALPI) is released separately: bump sdk-monorepo's
  Dispatch toolkit submodule to the release carrying this change and publish
  it per environment.
- After #1561 merges, sync the vendored contract (`npm run openapi:sync --
<gateway openapi.json>` then `npm run openapi:gen`); that drops `summary`
  from `NewThesis` / `ThesisUpdate`.

## Verification

`npx vitest run`, `npx tsc --noEmit`, `npx eslint .`, `npx prettier --check .`,
`npm run build`. New or changed tests: `--title` and `--summary` refused on
terminal and embedded create and update before any request; create and
update bodies without `title`/`summary`; terminal and agent help name the
summary, state that Alva generates it, and mention no `--title`/`--summary`.
