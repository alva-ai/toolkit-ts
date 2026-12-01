# feat(cli): sign in with an API key limited to chosen permissions

Local record for toolkit-ts. Primary record: alva-backend
`docs/changelogs/2026-11-30-scoped-api-keys.md` (Phase 1, B2, B5, D6, D11).

## Change in this repository

- `alva auth login --read-only | --permissions <a,b> [--expires-in <days>]`
  asks for a limited key:
  - the authorize URL's `scope` is `cli` followed by the permission names or
    `preset:read_only`;
  - `key_expires_in` carries the lifetime (default 90, at most 365 days);
  - without these flags the request stays `scope=cli`, a full-access key, as
    before.
- `/oauth/token`'s granted `scope` and `expires_in` are saved in the profile
  (`permissions`, `expiresAt`). Writing a full-access key drops them.
- `whoami` reports a limited or expiring key under `_meta.key`. Every command
  warns in the week before the stored key expires.
- An `AlvaError` from a limited key prints a `hint`:
  - for `requiredPermission`: the `alva auth login --permissions` union, or a
    full-access key for `trading_limits:write`, `agent:invoke` and
    `automation:write`, which a key never holds;
  - for `API_KEY_SCOPE_DENIED` (commands still on `/api/v1`): a full-access
    key.
- The post-configure Arrays JWT step is skipped with a note when the key
  lacks the permission (D11 moved the route to `credentials:write`).

## Deviation from the primary record

The record named `alva auth status`; the CLI has no such command, so the
key's limits appear in `whoami`'s `_meta.key` instead.

## Verification

- `npm run lint`, `npm run format:check`, `npm run typecheck`: ok.
- `npm test`: 75 files, 1298 tests passed.
- New tests:
  - `test/cli/keyGrant.test.ts`: flags, scope, hints, expiry;
  - `test/cli/authLogin.test.ts`: `--read-only` URL and saved grant, flag
    conflict;
  - `test/config.test.ts`: limits saved, dropped and file-only;
  - `test/postConfigureHooks.test.ts`: a skipped hook.
