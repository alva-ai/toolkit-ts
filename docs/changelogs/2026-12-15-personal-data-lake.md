# feat(lake): collect and query the Personal Data Lake with alva lake

Local record. Primary record: alfs
`docs/changelogs/2026-12-15-personal-data-lake.md` (alfs#435), D13. Gateway:
alva-gateway#1677.

## 1. Background and Current State

- Gateway #1677 adds `/api/v2` lake routes over ALFS's LakeService: datasets
  under `~/lake`, records, objects and cross-dataset queries.
- The toolkit's vendored contract (`openapi/alva-platform-v2.json`) trails the
  gateway's.

## 2. Problem Model and End-to-End Behavior

- Agents (embedded ALPI catalog), terminal users and scripts need one surface
  to collect into and query the lake.
- B9 of the primary record: `client.lake.*` and `alva lake …` with the same
  paths in both catalogs.

## 3. Research, Findings, and Architecture Decision

- **T1** — The commands are resource-shaped (AGENTS.md):
  - `lake summary`;
  - `lake datasets list|get|create|update|delete`;
  - `lake records write|list|get|delete`;
  - `lake objects put|get`;
  - `lake query`.
    One table, `lakeCommands(local)`, feeds both catalogs.
- **T2** — Inputs:
  - `--records` takes inline JSON (an array, an object or JSON Lines).
    `--json` is already the global output switch.
  - `--records-path`, `--path` and `--text-path` read from ALFS.
  - `--file` and `--text-file` read local files and exist only in the
    terminal catalog: the embedded profile omits local-file flags.
  - A record may give `data` as an object; the CLI sends it as `dataJson`.
- **T3** — Only the lake paths and their schemas are merged into the vendored
  contract (1502 added lines, no other change). A full sync would also pull
  unrelated contract drift (trading orders, thesis suggestions) that this
  change should not carry.
- `lake datasets delete` needs `--confirm <name>`. `lake objects get` prints
  raw bytes, with `--offset/--size` for a range.

## 4. Implementation Design

- `src/resources/lake.ts` (`LakeResource`), `client.lake`.
- `src/cli/lake.ts`: the command table, the dispatcher and `parseRecords`.
- `dispatch.ts`: the `lake` case, `LAKE_HELP` and the help line. `agentHelp.ts`:
  the agent line and the `lake` help.
- The two catalogs, and the generated contract and types.

## 5. Verification and E2E Design

- `npx vitest run`: 83 files and 1541 tests pass. `test/cli/lake.test.ts`
  runs every command in both catalogs against the fake `/api/v2`, plus
  `parseRecords` and the embedded refusal of `--file`. The agent profile
  inventory is 173 leaves.
- `npx tsc --noEmit`, `eslint` on the changed files and `prettier --check .`
  are clean.
- E2E Required: no. After release, Dispatch is bumped in sdk-monorepo for
  ALPI.

## 6. Human Decisions and Interaction

- See the primary record §6.
