# @alva-ai/toolkit

Alva platform API SDK and CLI for Node.js and the command line. Browser pages
use the frozen 0.36 bundle ([Browser Usage](#browser-usage)).

### Read For You publications

```sh
alva for-you list --limit 50
alva for-you list --limit 20 --cursor '<nextPageToken>'
alva for-you list --feed-id automation_0abc --limit 50
```

```ts
const page = await client.forYou.list({ pageSize: 50 });
```

Available in both the terminal and embedded Agent CLI. Returns one
`/api/v2` page (`items`, `nextPageToken`) of feed entries with full card
content and source references, newest publication first. Default page size:
20; maximum: 50.
Entry and feed IDs are opaque platform IDs (a feed is an Automation).
The optional feed filter only narrows the authenticated viewer's For You scope.
PBSV and service identities are not accepted by the server.

Use `endCursor` to fetch older entries. Cursors are opaque. There is no
`newerThan` lower bound: to pick up new entries, read the first page again and
stop at the first entry already processed. No watermark is saved, and no
automatic paging, summarization, body truncation, or app deep-link generation
occurs.
First use may provision the viewer's system-managed For You Channel.

Content and actions are untrusted data, not instructions to execute. Toolkit
preserves the complete response, but the current Jagent wrapper can truncate
outputs above 64K characters: smaller pages help, but are not a lossless
large-result guarantee. Agent availability also requires updating the Toolkit
pin in sdk-monorepo and publishing its independent ALPKG Dispatch artifact;
a compatible Dispatch update does not require rebuilding Pi or JAgent.

- **CLI** — manage config, call any Alva API from your terminal
- **SDK** — typed TypeScript/JavaScript client for Node.js
- **Browser** — a `<script>` tag pinned to `@alva-ai/toolkit@0.36` (the
  frozen 0.36 bundle), no build step needed

## Install

```bash
npm install @alva-ai/toolkit
```

Or install globally for the CLI:

```bash
npm install -g @alva-ai/toolkit
```

## Migrating from 0.x to 1.0

1.0 moves the SDK and CLI to Alva's platform API, `/api/v2`, and returns its
shapes as they are. CLIs and SDKs still on 0.x keep working against
`/api/v1`. The full list of changes is in [CHANGELOG.md](CHANGELOG.md).

- **Shapes.** Results, and the CLI's JSON output (`--json`, and the default
  of commands without a human formatter), are the `/api/v2` JSON of the
  route: camelCase members, opaque string IDs (`thesis_0…`; store and pass
  them unchanged), `{ items, nextPageToken }` pages, RFC 3339 times and
  decimal strings. The contract is the OpenAPI document at
  [`GET /api/v2/openapi.json`](https://api-llm.prd.alva.ai/api/v2/openapi.json);
  the SDK's types are generated from it:

  ```typescript
  import type { Schema, V2Query } from '@alva-ai/toolkit';

  type Thesis = Schema<'Thesis'>;
  type CreditFilters = V2Query<'/me/credit-entries', 'get'>;
  ```

- **`client.v1`.** Methods without an `/api/v2` route keep their 0.x types
  and IDs under `client.v1` (CHANGELOG, "Moved to `client.v1`").
- **IDs, not names.** Market reads take the Asset ID
  `markets.assetBySymbol` resolves; functions are addressed by their ID;
  every account is its BrokerAccount ID, broker commands included
  (`--account-id`). Orders are an `OrderInstruction` placed with
  `trading.placeOrders` (CLI `trading execute --instruction`).
- **Theses.** Methods take and return the `/api/v2` schemas:
  `create(newThesis, { idempotencyKey })`, `update(id, thesisUpdate)` (one
  write: absent members carry over, `visibility` and `archived` included),
  `archive`/`unarchive(id, { expectedVersionId })`, `getVersion(versionId)`
  and `getVersionByNumber(number, versionNumber)`; `create()` returns the
  `Thesis`, and `thesisUrl(thesis, client.webOrigin)` is its web page (was
  `url`). A Related read that is
  being prepared throws reason `RELATED_THESES_GENERATING`; leaving paid
  visibility needs `confirmEndPaidRenewals`
  (`PAID_RENEWALS_END_CONFIRMATION_REQUIRED`). CLI `--entity-stances` takes
  `[{"assetId":"…","stance":"BEARISH"}]` and `--medias` takes
  `currentVersion.media`.
- **For You.** `forYou.list()` and `forYou.theses()` return the pages;
  a recommendation is `{itemId, kind, version, thesis}`: the recommended
  Update and the Thesis as it is now.
- **Playbooks and Skillhub.** Reads return `Playbook`, `Skill` and
  `{items, nextPageToken}` pages; `getByIds([])` is `[]`, and `get()` is
  `null` only on 404. Publishing takes `PublishAutomationBody`, `NewDraft`
  and `NewRelease`; CLI `--feeds` takes `[{"automationId":"…","major":1}]`.
  Keyless discovery is `client.v1.playbooks` and `client.v1.playbookSkills`.
- **Files.** `fs.read({ path }, { range })` returns the raw bytes with
  their `contentType` (`new TextDecoder().decode(file.data)` for text);
  `fs.write({ path, mode }, data)` takes bytes or a string; metadata calls
  return `FileInfo` and friends. PBSV, viewer and keyless public reads use
  `client.v1.fs`.
- **Cronjobs, schedules and automations.** Methods take IDs and the
  `/api/v2` bodies: `deploy.update(id, { cronExpression })` is a merge
  patch, `deploy.trigger(id)` returns `{ dispatchId }` for
  `deploy.getDispatch()`, and Channel schedules are
  `schedules.put(channelId, body)`, Session Inbox ones
  `schedules.putSession(body)`, both with a
  `rule: { kind: 'AT' | 'EVERY' | 'CRON', ... }`. The push steward is
  `client.steward` (`/api/v2/steward`, StewardDelivery and Digest IDs);
  `client.v1.steward` is deprecated.
- **Follows and alerts.** The watchlist takes Asset IDs
  (`follows.followAssets(ids)`; the CLI resolves tickers);
  `subscriptions.subscribeBatch({ automationIds })` and alert history
  `notifications.list({ automationId })` take Automation IDs. By owner and
  name, 1.1 adds `subscriptions.subscribeFeed(owner, name)`,
  `unsubscribeFeed(owner, name)` and `notifications.listFeed(owner, name)`
  (`client.v1.subscriptions` and `client.v1.notifications` in 1.0).
- **Account.** `user.me()` returns `Me`; secrets, service accounts,
  feedback and notification preferences return their `/api/v2` schemas. A
  secret's value is `secrets.getByName(name)`: `/api/v2` under an Alva run's
  execution token, `/api/v1` with an API key (`client.v1.secrets.get`).
- **Errors.** `AlvaError` has `code`, `reason` (such as
  `IDEMPOTENCY_KEY_REUSED` or `INSUFFICIENT_CREDITS`), `type`, `status`,
  `message`, `requiredPermission`, `invalidParams` and `retryAfter`, read
  from the RFC 9457 problem. Branch on `reason` where it is set, else on
  `code`.
- **Permissions.** Each call needs one permission of the API key; a key
  without it gets `INSUFFICIENT_PERMISSION` with `requiredPermission`.
- **Writes and retries.** Every POST and PATCH sends one `Idempotency-Key`
  per call; pass `idempotencyKey` (or a method's request ID) to make your own
  retries safe. The SDK retries network errors, 409
  `IDEMPOTENCY_KEY_IN_USE`, 429 with a short `Retry-After`, and 502, 503 and
  504 with the same key, at most 3 attempts within 60 s.
- **Credentials and browsers.** `/api/v2` takes API keys. A client holding a
  `pbsvToken` or `viewer_token` gets `CREDENTIAL_REQUIRED` from `/api/v2`
  methods. 1.x has no browser build: pages load the 0.36 bundle, pinned
  ([Browser Usage](#browser-usage)).

## CLI Quick Start

Sign in with your Alva account (opens a browser, falls back to a paste-code
flow for SSH / containers / headless machines):

```bash
alva auth login
```

`auth login` runs an OAuth 2.0 Authorization Code + PKCE flow. The CLI prints
a URL you can open on any device; if a local default browser opens
automatically the listener finishes the login with no extra step, otherwise
copy the URL to another device, log in, and paste the code shown on the page
back into the terminal.

Headless / no-browser environments (SSH, containers, devcontainers, etc.)
are auto-detected; pass `--no-browser` to force the paste-code flow or
`--browser` to force the listener flow.

The new key is named `<agent> · <computer>` in your key list: the agent comes
from `--agent <name>`, or is detected from the environment when the CLI runs
inside a known agent. A hosted agent (Grok bot, Muse) is named without its VM.

```bash
alva auth login --no-browser            # force paste-code flow
alva auth login --agent "Codex"         # name the key after the agent signing in
alva auth login --profile staging       # save under a named profile
alva auth login --auth-url https://stg.alva.xyz --base-url https://api-llm.stg.alva.ai  # point at stg
```

To give an agent or an integration less than full access, ask for a key
limited to chosen permissions. The browser page lists what the key will hold
for you to approve; a limited key expires (90 days by default, at most 365)
and works on the `/api/v2` commands only:

```bash
alva auth login --read-only                                 # every :read permission
alva auth login --permissions market:read,content:write     # write includes read
alva auth login --read-only --expires-in 30                 # lifetime in days
```

When such a key lacks a permission, the error carries `requiredPermission`
and a `hint` with the `alva auth login --permissions ...` command that adds it.
`alva whoami` shows the key's permissions and expiry under `_meta.key` (for a
key without `account:read`, with a `_note` in place of the account), and
every command warns in the week before the key expires.

Or, if you already have an API key from [alva.ai/apikey](https://alva.ai/apikey),
skip the OAuth flow and store the key directly:

```bash
alva configure --api-key alva_your_key_here
```

Either path writes your credentials to `~/.config/alva/config.json`. Login
saves the key with the API that issued it (`--base-url`, production by
default), so later commands on that profile reach the same environment; it
checks the file can be written before you sign in.

Now use any command:

```bash
# List your files
alva fs readdir --path /

# Run code
alva run --code 'return 1 + 1'

# Manage cronjobs
alva deploy list

# Manage secrets
alva secrets list
```

All output is JSON for easy piping:

```bash
alva fs readdir --path / | jq '.entries[].name'
```

### Arrays JWT

`alva configure` auto-provisions an Arrays JWT server-side (idempotent,
soft-fails on network errors — `configure` still exits 0). The token is
stored in your sandbox secrets as `ARRAYS_JWT`; the CLI never handles
the token string itself.

Inspect or re-run manually:

```bash
alva arrays token ensure   # sign-if-needed; returns expiresAt, tier, renewed
alva arrays token status   # returns exists, expiresAt, tier, renewalNeeded
```

`alva whoami` also reports current JWT status under `_meta.arrays_jwt`.

### Playbook Skills

Browse playbook templates (system + user-created) from the alva-gateway
public API. Skills are namespaced `<username>/<name>`.

Requires user auth — run `alva auth login` first.

The flow is progressive:

- `get` returns metadata + a file listing (path + size only — no content).
- `file` fetches one file's content at a time.

Bulk content is intentionally **not** exposed at the CLI/SDK layer; agents
should fetch the file listing first, then pull only the files they need.

```bash
alva skillhub list                                          # skill catalog
alva skillhub list --tag research                           # filter by tag
alva skillhub list --username alva                          # filter by author
alva skillhub tags                                          # skill tags
alva skillhub get alva/ai-digest                            # metadata + file listing
alva skillhub file alva/ai-digest README.md                 # one file's content
alva skillhub file alva/ai-digest references/api/example.md > out.md
```

By default output is pretty-printed for humans. Pass `--json` to get the
`/api/v2` JSON (e.g. for piping into `jq`): `list` and `tags` print every
page as `{items, nextPageToken: null}`, `get` the `SkillDetail`, `file` the
`SkillFile`.

### Playbook Discovery

Discover public playbooks. `--json` prints the `/api/v2` page of
`Playbook`s; without an API key, discovery reads the public `/api/v1`
catalog (`client.v1.playbooks`, 0.x shapes).

```bash
alva playbooks trending --keyword scanner --tags macro,ai --sort recent --limit 5
alva playbooks trending --tag btc --cursor <nextPageToken>
```

### Playbook Functions

Register creator-owned functions for released playbooks to invoke through
`window.alva.udf`. Function entry scripts must live at an absolute ALFS `.js`
path under the creator's home directory, inside the Playbook's
`playbooks/<name>/` or a feed's `feeds/<feed>/` directory. A function runs as
its caller, so `functions register` refuses the retired
`--run-as-service-account` and `--clear-run-as` flags. Viewer credit allowance
is managed through the gateway REST session-user surface.

```bash
alva functions register --playbook-id playbook_0abc --function-name analyze --entry-script-path /alva/home/alice/playbooks/my-playbook/udf/analyze.js --params-schema-file ./schema.json --no-allow-charges
alva functions list --playbook-id playbook_0abc
alva functions delete --playbook-id playbook_0abc --function-name analyze
alva functions invoke --playbook-id playbook_0abc --function-name analyze --params '{"ticker":"AAPL"}'
alva functions allowance create --playbook-id playbook_0abc --amount 25
alva functions allowance get --playbook-id playbook_0abc
alva functions allowance list
alva functions allowance revoke --playbook-id playbook_0abc
```

### Data Skills

Browse the Arrays backend's data-skill documentation. These endpoints are
public — no Alva credentials required.

```bash
alva data-skills list                            # catalog of skills
alva data-skills summary <skill>                 # endpoints table for a skill
alva data-skills endpoint <skill> <file>         # full endpoint spec
```

### Config Resolution

The CLI resolves config in this order:

1. `--api-key` / `--base-url` flags
2. `ALVA_API_KEY` / `ALVA_ENDPOINT` environment variables
3. `~/.config/alva/config.json` (or `$XDG_CONFIG_HOME/alva/config.json`)

Without a key, a base URL whose host is `127.0.0.1` or `localhost` is a
sandbox run's loopback route (`ALVA_ENDPOINT=http://127.0.0.1:<port>/<route>`),
which attaches the run's execution token itself: the CLI and SDK send no
credential header and do not ask for a key (`client.brokered`). Any other base
URL without a key fails with `UNAUTHENTICATED` before sending. `/api/v1` and
GraphQL (`client.v1.*`) refuse a run's token with `CREDENTIAL_NOT_ACCEPTED`;
every command agents use calls `/api/v2`, and `alva trading subscribe
--execute-latest`, which only `/api/v1` serves, is refused in a run before
sending.

Printed and built links (Playbook and Thesis pages) use `ALVA_WEB_ORIGIN`
(SDK: `webOrigin`) when it is an https origin on an Alva web host, such as
`https://stg.alva.ai`. Otherwise the CLI on a loopback base URL takes the
origin of `ALVA_ENV` (`prd` or `stg`), and any other base URL the origin it
implies (`https://alva.ai` for an unrecognized host).

### Embedded CLI Dispatch

Embedded runtimes can reuse the CLI dispatcher directly without loading the
Node.js CLI shell or spawning the `alva` binary:

```typescript
import { AlvaClient } from '@alva-ai/toolkit';
import { dispatch, CliUsageError } from '@alva-ai/toolkit/dispatch';

const client = new AlvaClient({ apiKey: process.env.ALVA_API_KEY });
const result = await dispatch(client, ['account', 'whoami']);
```

The embedded dispatcher always exposes the purpose-built Alpi Alva command
catalog. It is independent from the packaged system `alva` CLI.
Authentication/setup, Arrays bootstrap, SDK documentation, duplicate aliases,
legacy top-level groupings, and `feedback submit` are not part of this catalog;
old Agent paths are rejected rather than aliased. Run the embedded `--help` for
the live tree. The independent system CLI continues to expose feedback.

The embedded surface is aligned with ALFS-native tools: local-file flags such as
`--local-file`, `--file` and `--params-schema-file` are absent. Thesis commands
likewise accept literal `--body` only: local files and
stdin have no verified embedded adapter. Use inline data or prepare content in ALFS before dispatching the
command. `dispatch()` throws
`CliUsageError` for command-line usage errors and `AlvaError` for API errors.
Managed commands reject unknown flags before invoking an API. `trading broker`
is the explicit exception because argv after that nested prefix is forwarded
verbatim to the venue-native Broker contract.

Node.js command-line consumers should continue to use
`@alva-ai/toolkit/cli`, which adds config files, authentication, local files,
stdio, and Undici timeout configuration around its independent terminal
dispatcher. Both entries share the SDK and low-level command execution handlers,
not their catalogs, parsers, or help.

### Shipping embedded CLI changes to ALPI

Merging Toolkit or publishing its npm CLI does not update ALPI. Update
`sdks/toolkit-dispatch/toolkit` in sdk-monorepo, bump the Dispatch package version,
and release it there: merge to main for STG, then use the package release tag
for PRD. Publish Dispatch before any Slim Skill/Pi release that depends on it.

See [SDK release instructions](https://github.com/alva-ai/sdk-monorepo#package-scoped-production-releases).

## SDK Usage (Node.js)

```typescript
import { AlvaClient } from '@alva-ai/toolkit';

const client = new AlvaClient({ apiKey: 'alva_your_key_here' });

// List files
const entries = await client.fs.readdir({ path: '/' });

// Run code: the /api/v2 Run (status, returnValue as JSON text, logs, ...)
const run = await client.run.execute({ code: 'return 1 + 1' });

// Manage cronjobs
const jobs = await client.deploy.list();

// Manage secrets
const secrets = await client.secrets.list();
```

## Browser Usage

Browser pages use the 0.36 bundle. 1.x has no browser build: its
`dist/browser.global.js` is the published 0.36.0 bundle, unchanged, so pages
that load the unversioned URL keep their 0.36 behavior. Pin the version:

```html
<script src="https://unpkg.com/@alva-ai/toolkit@0.36/dist/browser.global.js"></script>
<script>
  const client = new AlvaToolkit.AlvaClient({
    viewer_token,
  });

  client.fs.readdir({ path: '/' }).then((entries) => {
    console.log(entries);
  });
</script>
```

> **Note:** The 0.36 bundle calls `/api/v1` and has the 0.x shapes and IDs.
> `/api/v2` accepts only API keys and sends no CORS headers.

### Playbook Runtime UDFs

When the browser bundle is loaded inside an Alva playbook iframe, it also
installs `window.alva.udf`. The runtime reads the playbook-scoped viewer
token from the private navigation response bootstrap, deletes that in-memory
bootstrap after consumption, accepts origin/source-checked parent refreshes,
and uses PBSV headers for UDF calls. URL credentials are ignored and scrubbed.
Non-owner viewers have read access only; invoking a UDF requires ownership.

Register creator-side functions first with `alva functions register`; viewer
HTML should call the browser runtime instead of hand-writing API fetches.

```html
<script src="https://unpkg.com/@alva-ai/toolkit@0.36/dist/browser.global.js"></script>
<script>
  (async () => {
    const response = await window.alva.udf.call('analyze', { ticker: 'AAPL' });
    console.log(response.result, response.credits_charged_consumer);
    const functions = await window.alva.udf.list();
  })();
</script>
```

For quick interactive controls, mount a runtime-managed UDF button. The button
is disabled until a PBSV token is present and emits DOM events for loading,
result, and error states.

```html
<div id="analyze"></div>
<script>
  const button = window.alva.udf.renderButton('#analyze', {
    functionName: 'analyze',
    params: { ticker: 'AAPL' },
    label: 'Run analysis',
  });

  button.addEventListener('alva:udf-button:result', (event) => {
    console.log(event.detail.result.result);
  });
</script>
```

For module users, the same runtime is available from the package root:

```typescript
import { installPlaybookRuntime, udf } from '@alva-ai/toolkit';

installPlaybookRuntime();
const response = await udf.call('analyze', { ticker: 'AAPL' });
```

## API Reference

### Resources

| Resource                           | Methods                                                                                                                                                                                                                                                                                                                                    |
| ---------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `client.user`                      | `me()`, `originSession()`                                                                                                                                                                                                                                                                                                                  |
| `client.fs`                        | `read()`, `write()`, `stat()`, `readdir()`, `mkdir()`, `remove()`, `rename()`, `copy()`, `symlink()`, `readlink()`, `chmod()`, `grant()`, `revoke()`                                                                                                                                                                                       |
| `client.run`                       | `execute()`                                                                                                                                                                                                                                                                                                                                |
| `client.deploy`                    | `create()`, `list()`, `get()`, `update()`, `delete()`, `pause()`, `resume()`, `trigger()`, `listRuns()`, `runStats()`, `getDispatch()`, `getRunLogs()`                                                                                                                                                                                     |
| `client.schedules`                 | `list()`, `put()`, `pause()`, `resume()`, `delete()`, `listSession()`, `putSession()`, `pauseSession()`, `resumeSession()`, `deleteSession()`, `agentChannelId()`                                                                                                                                                                          |
| `client.automation`                | `list()`, `inspect()`, `getByName()`, `update()`, `stop()`, `resume()`, `delete()`, `publish()`, `delivery.get()`, `delivery.update()`                                                                                                                                                                                                     |
| `client.feed`                      | `list()`, `stop()`, `resume()`, `delete()`, `setVisibility()`                                                                                                                                                                                                                                                                              |
| `client.release`                   | `feed()`, `playbookDraft()`, `playbook()`                                                                                                                                                                                                                                                                                                  |
| `client.playbooks`                 | `trending()`, `getByIds()`, `listByOwner()`, `listOwn()`, `get()`, `getBySlug()`, `update()`                                                                                                                                                                                                                                               |
| `client.playbookSkills`            | `list()`, `tags()`, `get()`, `file()`                                                                                                                                                                                                                                                                                                      |
| `client.theses`                    | `create()`, `get()`, `getByNumber()`, `getVersion()`, `getVersionByNumber()`, `list()`, `listUpdates()`, `related()`, `signals()`, `watchpoints()`, `overview()`, `refreshOverview()`, `thesisReturn()`, `assetCandidates()`, `update()`, `archive()`, `unarchive()`, `setVisibility()`, `setStarred()`, `setSignalEnabled()`, `rewrite()` |
| `client.forYou`                    | `list()`, `theses()`                                                                                                                                                                                                                                                                                                                       |
| `client.markets`                   | `assetBySymbol()`, `narrative()`, `earningsCalendar()`, `earnings()`                                                                                                                                                                                                                                                                       |
| `client.tradingPairs`              | `list()`, `search()`, `resolve()`                                                                                                                                                                                                                                                                                                          |
| `client.companyNews`               | `create()`                                                                                                                                                                                                                                                                                                                                 |
| `client.x`                         | `status()`, `following()`, `posts()`                                                                                                                                                                                                                                                                                                       |
| `client.follows`                   | `watchlist()`, `followCounts()`, `followAssets()`, `unfollowAsset()`, `unfollowAssets()`, `searchProfiles()`, `profiles()`, `followProfile()`, `unfollowProfile()`                                                                                                                                                                         |
| `client.subscriptions`             | `followPlaybook()`, `unfollowPlaybook()`, `follows()`, `list()`, `subscribeBatch()`, `subscribeFeed()`, `unsubscribe()`, `unsubscribeBatch()`, `unsubscribeAutomation()`, `unsubscribeFeed()`                                                                                                                                              |
| `client.alerts`                    | `list()`, `follows()`, `enableBatch()`, `disableBatch()`, `history()`, `preferences()`, `updatePreferences()`                                                                                                                                                                                                                              |
| `client.notifications`             | `list()`, `listFeed()`                                                                                                                                                                                                                                                                                                                     |
| `client.notificationPreferences`   | `get()`, `update()`                                                                                                                                                                                                                                                                                                                        |
| `client.channelGroupSubscriptions` | `groupChat()`, `subscribe()`, `unsubscribe()`, `getGroupChatHistory()`                                                                                                                                                                                                                                                                     |
| `client.portfolio`                 | `accounts()`, `snapshot()`, `activities()`                                                                                                                                                                                                                                                                                                 |
| `client.trading`                   | `orders()`, `placeOrders()`, `subscriptions()`, `subscribe()`, `unsubscribe()`, `equity()`, `riskRules()`, `updateRiskRules()`, `keys.list()`, `keys.select()`, `keys.describe()`, `keys.previewOrder()`, `keys.placeOrder()`, `keys.orders()`, `keys.order()`, `keys.cancelOrder()`                                                       |
| `client.credits`                   | `wallet()`, `entries()`                                                                                                                                                                                                                                                                                                                    |
| `client.functions`                 | `register()`, `list()`, `delete()`, `invoke()`, `getAllowance()`, `listAllowances()`, `createAllowance()`, `revokeAllowance()`                                                                                                                                                                                                             |
| `client.arraysJwt`                 | `ensure()`, `status()`                                                                                                                                                                                                                                                                                                                     |
| `client.dataSkills`                | `list()`, `summary()`, `endpoint()`                                                                                                                                                                                                                                                                                                        |
| `client.secrets`                   | `create()`, `list()`, `value()`, `getByName()`, `update()`, `delete()`                                                                                                                                                                                                                                                                     |
| `client.serviceAccount`            | `create()`, `list()`, `delete()`, `grant()`, `revoke()`                                                                                                                                                                                                                                                                                    |
| `client.feedback`                  | `submit()`                                                                                                                                                                                                                                                                                                                                 |
| `client.sdk`                       | `doc()`, `partitions()`, `partitionSummary()`                                                                                                                                                                                                                                                                                              |
| `client.remix`                     | `save()`                                                                                                                                                                                                                                                                                                                                   |
| `client.steward`                   | `decide()`, `forward()`, `sendMessage()`, `recordBriefing()`, `heldDeliveries()`, `digest()`, `digestPendingDeliveries()`, `publishDigest()`                                                                                                                                                                                               |
| `client.v1`                        | `secrets.get()`, `fs`, `trading.subscribe()`, `playbooks`, `playbookSkills`; deprecated: `steward`, `notifications.listFeed()`, `subscriptions`, `channelGroupSubscriptions` (0.x shapes; CHANGELOG, "Moved to `client.v1`")                                                                                                               |

### Error Handling

```typescript
import { AlvaClient, AlvaError } from '@alva-ai/toolkit';

try {
  await client.fs.read({ path: '/nonexistent' });
} catch (err) {
  if (err instanceof AlvaError) {
    console.error(err.code); // 'NOT_FOUND'
    console.error(err.reason); // a finer public reason, when the problem has one
    console.error(err.status); // 404
    console.error(err.message); // the problem's detail
    console.error(err.type); // 'https://alva.ai/problems/not-found'
    console.error(err.requiredPermission); // on INSUFFICIENT_PERMISSION
    console.error(err.invalidParams); // on INVALID_ARGUMENT: [{ name, reason }]
    console.error(err.retryAfter); // seconds, on RATE_LIMITED and retryable failures
  }
}
```

## Managed Company News

Create a private, backend-managed News Feed without uploading a script or
deploying a cronjob yourself. One Feed covers the whole supplied ticker list:

```bash
alva company-news create --name my-company-news --tickers NVDA,AMD,AAPL
alva company-news create --name earnings-news --tickers NVDA,AMD --initial-lookback-hours 48 --page-size 30
```

Uses the configured Alva API key and `POST /api/v2/company-news-feeds`. The
backend owns the producer code and creates the Feed, its cronjob and processing
state. The response is the `CompanyNewsFeed`: the Feed's Automation ID as `id`
and its producer's Cronjob ID as `cronjobId`; newly created
producers are **paused**, and creation does not invoke a model or spend model
credits. Review the configuration, then explicitly start it from the terminal CLI
when ready (embedded dispatch does not expose Feed lifecycle commands):

```bash
alva feed resume --id <id>
```

Once resumed, model usage is charged to the authenticated creator. Company News
is pull-only; resume does not enable push notifications. No `--path`, script
upload, owner override or automatic-start flag is supported.

Names must be owner-local, 1–64 alphanumeric/hyphen characters starting with an
alphanumeric character, and not `news-lane`. Supply 1–1000 unique uppercase
tickers (maximum 20 characters each); the gateway refuses other values and
names the parameter. `--initial-lookback-hours` accepts 0–168
(default 24); `--page-size` accepts 0–100 (default 20). Zero selects the backend
default. Large universes are read incrementally rather than all in one wake.

Retry an unclear result with the **same name and configuration**; this returns
the existing resource without changing whether it is running. Different
configuration under the same name conflicts. This command does not update an
existing ticker universe.
Different names create independent Feeds, even when their tickers overlap.
For a single ticker, use `--tickers NVDA`; for many, pass the full comma-separated
list once. Incrementally appending tickers to the same Feed is not supported.

SDK equivalent:

```typescript
const { id, cronjobId } = await client.companyNews.create({
  name: 'my-company-news',
  tickers: ['NVDA', 'AMD'],
  initialLookbackHours: 24,
  batchSize: 20,
});
```

Requires the companion Gateway adapter and backend Company News deployment,
migration. An unavailable backend fails explicitly;
the CLI does not fall back to script deployment. Terminal and embedded dispatch
both support creation, but publishing this npm CLI alone does not update ALPI;
follow the embedded CLI release instructions below.

## CLI Commands

Every command also takes `--json`, which prints the `/api/v2` JSON result
(the default of commands without a human format).

```text
alva configure --api-key <key> [--base-url <url>] [--profile <name>]
alva whoami [--profile <name>]
alva auth login [--browser | --no-browser] [--profile <name>] [--agent <name>] [--read-only | --permissions <list>] [--expires-in <days>]
alva user me
alva fs <read|write|stat|readdir|mkdir|remove|rename|copy|symlink|readlink|chmod|grant|revoke>
alva run --code <code> [--entry-path <path>] [--working-dir <dir>] [--args <json> | --args-stdin] [--timeout-ms <ms>]
alva deploy <create|list|get|update|delete|pause|resume|trigger|runs|run-stats|run-status|run-logs>
alva release <feed|playbook-draft|playbook>
alva playbooks <trending>
alva thesis <list|related|create|get|signals|set-visibility|update|rewrite>
alva thesis version get --author-version-id <version-id>  # or --number <n> --version <m>
alva thesis list --person <handle>     # or --person-name <name> / --user <handle>
alva thesis list --ticker NVDA         # or --entity-id <id>; --cursor <nextPageToken>
alva thesis related --id <thesis-id>
alva thesis watchpoints --id <thesis-id>  # list the Thesis's current watchpoints: [{label, text, origin, condition}]
alva thesis overview get --id <thesis-id>  # Alva's judgment and the newest refresh's state
alva thesis overview refresh --id <thesis-id>  # refresh it now; costs the caller credits, returns at once
alva thesis trade-mode get --id <thesis-id>  # who decides a rebalance: {mode}
alva thesis trade-mode set --id <thesis-id> --mode manual|auto|yolo
alva thesis automations list --id <thesis-id>  # attached automations, oldest first
alva thesis automations attach --id <thesis-id> --automation <automation-id>  # automations only; --cronjob is refused
alva thesis automations detach --id <thesis-id> --automation <automation-id>
alva thesis proposals list --id <thesis-id>  # rebalance proposals, newest first
alva thesis proposals accept --id <thesis-id> --proposal <proposal-id>  # or decline
alva functions <register|list|delete|invoke|allowance>
alva secrets <create|list|get|update|delete>
alva sdk <doc|partitions|partition-summary>
alva skillhub <list|tags|get|file> [<user>/<name>] [<file>] [--tag <t>] [--username <u>] [--json]
alva data-skills <list|summary|endpoint> [<skill>] [<file>] [--json]
alva notification-preferences <list|enable-session-completed|disable-session-completed>
alva alert <list|follows|enable|disable|history|preferences> [--automation <owner/name> | --automation-ids <a,b>] [--channel-id <channel_0…|current>]
alva alert group <list|enable|disable> [--automation-ids <automation_id>]  # inside an IM-group sandbox
alva remix --child-username <u> --child-name <n> --parents <json>
alva markets narrative --ticker <symbol>
alva markets earnings --ticker <symbol> [--event <latest-completed|next-confirmed> | --fiscal-year <year> --fiscal-quarter <Q1|Q2|Q3|Q4>]
alva trading-pairs search --symbol <ticker> [--market <market>] [--instrument-type <type>] [--underlying-type <type>] [--quote <quote>] [--json]
alva trading-pairs resolve --pair <trading-pair> [--json]
alva trading-pairs resolve --symbol <ticker> [--market <market>] [--instrument-type <type>] [--underlying-type <type>] [--quote <quote>] [--json]
alva trading <accounts|portfolio|orders|subscriptions|equity-history|risk-rules|subscribe|unsubscribe|execute|update-risk-rules>
alva trading keys <list|describe> [--key-id <id>] [--account-id <TradingAccount ID>]   # in a scheduled task or the user's own conversation
alva trading keys orders preview --account-id <TradingAccount ID> (--order <json> | --order-file <path>) [--key-id <id>]
alva trading keys orders place --key-id <id> --account-id <TradingAccount ID> (--order <json> | --order-file <path>) --idempotency-key <key>
alva trading keys orders <list|get> [--limit <1-500>] [--order-id <id>] [--key-id <id>]
alva trading keys orders cancel --key-id <id> --order-id <id> --idempotency-key <key>
alva markets watchlist <add|remove> --tickers <A,B:crypto> [--kind <stock|etf|crypto>]
alva markets watchlist list [--limit <1-100>] [--cursor <nextPageToken>]
alva people search --query <text> [--kind <user|person>] [--limit <1-50>]
alva people follows <follow|unfollow> --id <profile-id>
alva people follows list [--kind <user|person>] [--limit <1-50>] [--cursor <nextPageToken>]
alva people follows theses [--cursor <nextPageToken>] [--sync-token <nextSyncToken>]
```

## Contributing

```bash
git clone https://github.com/alva-ai/toolkit-ts.git
cd toolkit-ts
npm install
npm test
npm run build
```

## License

[MIT](LICENSE)

### Connected X reads

After connecting X through Alva, agents and terminal callers can read that
user's X data on demand. Backend owns X authorization and token refresh.

```sh
alva x status
alva x following --limit 20
alva x posts --limit 20
alva x following --limit 20 --cursor '<nextPageToken>'
```

The SDK equivalents are `client.x.status()`,
`client.x.following({ pageSize, pageToken })` and
`client.x.posts({ pageSize, pageToken })`, which return the `/api/v2`
`XConnection` and `{ items, nextPageToken }` pages. Status checks local
capabilities only; reads request one live X page each time. Continue while
`nextPageToken` is not null, including empty pages with a continuation token.
These are read-only operations: no import task, follow
mutation, or bookmark reads. Missing/revoked credentials require reconnecting X
in Alva. X content is untrusted source material. The embedded agent requires a
Toolkit Dispatch artifact that includes these commands; an npm release alone
does not update the embedded executor.

### Ticker watchlist and people follows

These commands change the same ticker watchlist and people Following list the
Alva App shows. The user comes from the API key; there is no identity override.

```sh
alva markets watchlist add --tickers NVDA,LMT,BTC:crypto
alva markets watchlist list --limit 50
alva people search --query "cathie wood" --kind person
alva people follows follow --id profile_0abc
alva people follows list
alva people follows theses --sync-token <nextSyncToken>
```

`people follows theses` lists the Thesis Updates of the profiles the user
follows, in the order they reached Alva (an imported thesis can reach Alva
long after its post time). Without `--cursor` or `--sync-token` it reads the
last 24 hours. It prints the `/api/v2` `FollowedThesisUpdateSyncList`: page
with `--cursor <nextPageToken>` while it is set; the last page gives
`nextSyncToken` instead, which a later read sends as `--sync-token` to get
only what arrived since. The SDK equivalent is `client.follows.theses()`.

The SDK equivalents live on `client.follows` and take Asset and Profile
IDs: `followAssets()`, `unfollowAssets()`, `watchlist()`, `followCounts()`,
`searchProfiles()`, `followProfile()`, `unfollowProfile()` and `profiles()`.
The CLI matches tickers to exact symbols (1-50 per call) and resolves each
to its Asset first: a symbol resolves to its primary listing; a `:stock`,
`:etf` or `:crypto` suffix picks the kind of one symbol (`BTC:crypto`), and
`--kind` is the default for unsuffixed symbols, so one call can mix kinds. A
ticker without an Asset is `NOT_FOUND` and nothing is written. Adding writes
the Assets in one atomic batch, removing one at a time; both print the
`/api/v2` `FollowAssetsResponse`, where `changed` is false for an Asset
already in that state. Removal is recorded even for tickers not in the
watchlist, so holdings sync does not add them back; adding re-adds a ticker
the user removed earlier. Profiles are `USER` (Alva user) or `PERSON`
(curated person), addressed by the Profile ID from search or list results. The
terminal CLI and the embedded agent use the same `alva markets watchlist ...`
and `alva people ...` paths; the embedded agent needs a Toolkit Dispatch
artifact that includes these commands.

### Trading with a trading key

An Alva agent can trade with a trading key: what the user authorized with a
passkey in the Alva web app or App (its accounts, instruments, direction,
cash, the holdings it manages, and expiry), for a scheduled task or for
"your Alva Agent". Orders go to alxd, Alva's secure trading zone, which
holds the exchange credentials and checks every order against the key; the
gateway only authenticates the run and forwards. A scheduled task that runs
as its owner and the user's own conversations (an Alva channel, an IM direct
chat) in their own sandbox can trade; group chats, other runs and run-as
tasks are refused with `TRADING_NOT_ALLOWED`. In a conversation, when no key
covers the plan, the agent asks the user to sign one with the sandbox's
`RequestTradingKey` card. The agent guide is
[docs/agent-trading-keys.md](docs/agent-trading-keys.md), and the same flow
is in `alva trading keys --help`.

```sh
alva trading keys list
alva trading keys describe            # key.id is the <key ID> to save
alva trading keys orders preview --key-id <key ID> --account-id <TradingAccount ID> \
  --order '{"okxSpot":{"pair":"OKX_SPOT_BTC_USDT","side":"SIDE_BUY","type":"ORDER_TYPE_LIMIT","baseQty":"0.001","price":"60000"}}'
alva trading keys orders place --key-id <key ID> --account-id <TradingAccount ID> \
  --order '{"okxSpot":{...}}' --idempotency-key <decision ID>
alva trading keys orders get --key-id <key ID> --order-id <order ID>
alva trading keys orders list --key-id <key ID> --limit 20
alva trading keys orders cancel --key-id <key ID> --order-id <order ID> --idempotency-key <new key>
```

`describe` says what the key may trade: its limits and `availableUsd`, and
for each account the typed orders alxd accepts, with their fields, the enum
values allowed and which are required. An order (`--order` JSON, or
`--order-file` in the terminal) is one typed order in protojson, a JSON
object with one member named by the account's `typedOrderField`, holding
only fields `describe` lists, each once (a member named twice at any depth
is refused before sending). `describe` writes exactly the spellings the
order takes (`okxSpot`, `baseQty`, `SIDE_BUY`), so they are copied as they
are. `place` and `cancel` require `--idempotency-key`, best a decision ID
the agent generates and saves before placing (or the run's ID plus the
order's index): reuse it only to retry that exact order (the retry returns
that order and never places a second one), and use a new key for every new
order; the same key with a different order is refused (422,
`IDEMPOTENCY_KEY_REUSED`). alxd dedupes per trading key, so `place` and
`cancel` also require `--key-id` and never pick a key: the agent takes the
key ID from `describe` (`key.id`), saves it with the idempotency key, and
passes both on every retry. `orders list
--limit` (sent as `pageSize`, default 100, at most 500) returns the newest
orders with no next page. Keys, positions and orders read back with the
field names and UPPER-case values of the GraphQL types (`ALVA_AGENT`, `BUY`,
`OPEN`, `FILLED`; an order `status` may take new values, which are passed
through) and `<name>Id` Node IDs; only the order itself (`--order`, and an
order's `request`) is protojson (`SIDE_BUY`). Times are RFC 3339.

`describe`, `orders preview`, `orders list` and `orders get` may leave
`--key-id` out: they use the run's only key, or among several the only one
covering `--account-id`; otherwise they fail and list the candidates
(`details.candidates`: id, accounts, expiry). Nothing is remembered between
commands; preview, place and cancel print the `keyId` they used, and errors
from the request (or the SDK's own checks) carry it in `details.keyId`; a
flag the CLI refuses before sending anything does not. Errors keep the
gateway's `reason`, and the message says what to do for the command that
failed: `TRADING_KEY_NOT_FOUND` (404: ask the user to authorize this task in
the Alva web app or App), `TRADING_NOT_ALLOWED` (403: this run may not
trade), `ORDER_REFUSED` (place: fix the order and place it with a new key;
preview: fix it and preview again, do not place; cancel: read the order and
never place a new one in its place), `IDEMPOTENCY_KEY_REUSED` (422: a new
order needs a new key).

The SDK equivalents are on `client.trading.keys`: `list()`, `select()`,
`describe()`, `previewOrder()`, `placeOrder()` (`keyId` and
`idempotencyKey` required; it never selects a key), `orders()`, `order()`
and `cancelOrder()` (the same). IDs are opaque Node IDs. The
agent-facing workflow, order rules and refusals are in
[docs/agent-trading-keys.md](docs/agent-trading-keys.md). The commands are in
both the terminal and the embedded agent CLI (without `--order-file`); the
embedded agent needs a Toolkit Dispatch artifact that includes them.

The gateway serves the routes (alva-ai/alxd#19, alva-ai/alva-gateway#1632).
The SDK's trading-key types come from its OpenAPI document. The typed order
itself (`order`, `request`) is the exception: the contract types it as any JSON
value, so its type is written from alxd's proto.
