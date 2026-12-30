import { lakeCommands } from './lake.js';

export type FlagKind = 'boolean' | 'value';

export interface PositionalDefinition {
  readonly names: readonly string[];
  readonly min: number;
  readonly max: number;
}

export interface CommandDefinition {
  readonly path: readonly string[];
  readonly flags: Readonly<Record<string, FlagKind>>;
  readonly positionals: PositionalDefinition;
  readonly passthrough?: boolean;
}

export interface CommandOptions {
  readonly values?: readonly string[];
  readonly booleans?: readonly string[];
  readonly positionals?: readonly string[];
  readonly optionalPositionals?: number;
  readonly passthrough?: boolean;
}

export function command(
  path: string,
  {
    values = [],
    booleans = [],
    positionals = [],
    optionalPositionals = 0,
    passthrough = false,
  }: CommandOptions = {}
): CommandDefinition {
  const flags: Record<string, FlagKind> = {};
  for (const name of values) {
    flags[name] = 'value';
  }
  for (const name of booleans) {
    if (flags[name] !== undefined) {
      throw new Error(`CLI flag --${name} has conflicting definitions`);
    }
    flags[name] = 'boolean';
  }
  return {
    path: path.split(' '),
    flags,
    positionals: {
      names: positionals,
      min: positionals.length - optionalPositionals,
      max: positionals.length,
    },
    passthrough,
  };
}

export const GLOBAL_FLAG_DEFINITIONS: Readonly<Record<string, FlagKind>> = {
  'api-key': 'value',
  'base-url': 'value',
  profile: 'value',
  'arrays-endpoint': 'value',
  help: 'boolean',
  json: 'boolean',
};

export const COMMAND_DEFINITIONS: readonly CommandDefinition[] = [
  command('configure', {
    values: ['api-key', 'base-url', 'profile'],
  }),
  // Some route-map nodes are also valid help targets. Their handlers preserve
  // the existing bare-command help behavior while the trie still resolves
  // deeper leaves.
  command('auth'),
  command('auth login', {
    values: [
      'profile',
      'auth-url',
      'base-url',
      'agent',
      'permissions',
      'expires-in',
    ],
    booleans: ['browser', 'no-browser', 'read-only'],
  }),
  command('whoami'),
  command('user me'),

  command('fs read', { values: ['path', 'offset', 'size'] }),
  command('fs write', {
    values: ['path', 'data', 'file'],
    booleans: ['mkdir-parents', 'append'],
  }),
  command('fs stat', { values: ['path'] }),
  command('fs readdir', {
    values: ['path'],
    booleans: ['recursive'],
  }),
  command('fs mkdir', { values: ['path'] }),
  command('fs remove', {
    values: ['path'],
    booleans: ['recursive'],
  }),
  command('fs rename', { values: ['old-path', 'new-path'] }),
  command('fs copy', { values: ['src-path', 'dst-path'] }),
  command('fs symlink', { values: ['target-path', 'link-path'] }),
  command('fs readlink', { values: ['path'] }),
  command('fs chmod', { values: ['path', 'mode'] }),
  command('fs grant', { values: ['path', 'subject', 'permission'] }),
  command('fs revoke', { values: ['path', 'subject', 'permission'] }),

  command('run', {
    values: [
      'code',
      'local-file',
      'entry-path',
      'working-dir',
      'args',
      'max-heap-size-mb',
      'timeout-ms',
    ],
    booleans: ['args-stdin'],
  }),

  command('deploy create', {
    values: [
      'name',
      'path',
      'cron',
      'args',
      'max-heap-size-mb',
      'execution-timeout-seconds',
      'run-as-service-account',
      'end-at',
      'max-runs',
    ],
    booleans: ['push-notify'],
  }),
  command('deploy list', { values: ['limit', 'cursor'] }),
  command('deploy get', { values: ['id'] }),
  command('deploy update', {
    values: [
      'id',
      'name',
      'cron',
      'args',
      'max-heap-size-mb',
      'execution-timeout-seconds',
      'run-as-service-account',
    ],
    booleans: ['push-notify', 'clear-run-as'],
  }),
  command('deploy delete', { values: ['id'] }),
  command('deploy pause', { values: ['id'] }),
  command('deploy resume', { values: ['id'] }),
  command('deploy trigger', { values: ['id'] }),
  command('deploy runs', { values: ['id', 'first', 'cursor'] }),
  command('deploy run-stats', { values: ['id'] }),
  command('deploy run-status', {
    values: ['id', 'workflow-run-id'],
  }),
  command('deploy run-logs', { values: ['id', 'run-id'] }),

  command('schedule list', { values: ['channel-id', 'inbox-path'] }),
  command('schedule put', {
    values: [
      'channel-id',
      'inbox-path',
      'name',
      'message',
      'at',
      'after',
      'every',
      'cron',
      'timezone',
      'starts-at',
      'until',
      'max-occurrences',
    ],
  }),
  command('schedule pause', { values: ['channel-id', 'inbox-path', 'name'] }),
  command('schedule resume', { values: ['channel-id', 'inbox-path', 'name'] }),
  command('schedule delete', { values: ['channel-id', 'inbox-path', 'name'] }),
  command('steward decide', {
    values: ['inbox-path', 'delivery-id', 'decision', 'reason'],
  }),
  command('steward forward', {
    values: ['inbox-path', 'delivery-id', 'request-id'],
  }),
  command('steward send', {
    values: [
      'inbox-path',
      'body',
      'delivery-ids',
      'request-id',
      'digest-run-id',
    ],
  }),
  command('steward pending', {
    values: ['inbox-path', 'since', 'until', 'first', 'digest-run-id'],
  }),
  command('steward briefed', {
    values: ['inbox-path', 'delivery-ids', 'digest-run-id'],
  }),
  command('steward status', { values: ['inbox-path', 'digest-run-id'] }),

  command('company-news create', {
    values: ['name', 'tickers', 'initial-lookback-hours', 'page-size'],
  }),
  command('thesis create', {
    values: [
      'request-id',
      'images',
      'body',
      'body-file',
      'entity-ids',
      'entity-stances',
      'tickers',
      'visibility',
      'track-return',
      'signal-kinds',
      'signal-min-importance',
      'remixed-from',
    ],
    booleans: ['body-stdin'],
  }),
  command('thesis asset-candidates', {
    values: ['text', 'entity-ids', 'tickers', 'thesis-id'],
    booleans: ['no-discovery'],
  }),
  command('thesis return', { values: ['id'], booleans: ['detail'] }),
  command('thesis watchpoints', { values: ['id'] }),
  command('thesis overview get', { values: ['id'] }),
  command('thesis overview refresh', { values: ['id', 'request-id'] }),
  command('thesis trade-mode get', { values: ['id'] }),
  command('thesis trade-mode set', { values: ['id', 'mode'] }),
  command('thesis automations list', { values: ['id', 'first', 'cursor'] }),
  command('thesis automations attach', {
    // --cronjob parses only to be refused with its recovery advice.
    values: ['id', 'automation', 'cronjob'],
  }),
  command('thesis automations detach', {
    // --cronjob parses only to be refused with its recovery advice.
    values: ['id', 'automation', 'cronjob'],
  }),
  command('thesis proposals list', { values: ['id', 'first', 'cursor'] }),
  command('thesis proposals accept', { values: ['id', 'proposal'] }),
  command('thesis proposals decline', { values: ['id', 'proposal'] }),
  command('thesis list', {
    values: [
      'person',
      'person-name',
      'user',
      'ticker',
      'entity-id',
      'status',
      'first',
      'cursor',
    ],
  }),
  command('thesis related', { values: ['id', 'first', 'cursor'] }),
  command('thesis get', { values: ['id', 'number'] }),
  command('thesis version list', { values: ['id', 'first', 'cursor'] }),
  command('thesis version get', {
    values: ['author-version-id', 'number', 'version'],
  }),
  command('thesis signals', { values: ['id', 'first', 'cursor'] }),
  command('thesis set-visibility', {
    values: ['id', 'visibility'],
    booleans: ['confirm-end-paid-renewals'],
  }),
  command('thesis archive', {
    values: ['id', 'request-id', 'note', 'expected-author-version-id'],
  }),
  command('thesis star', { values: ['id'] }),
  command('thesis unstar', { values: ['id'] }),
  command('thesis set-signal-enabled', { values: ['id', 'enabled'] }),
  command('thesis signal-preferences get', { values: ['id'] }),
  command('thesis signal-preferences set', {
    values: ['id', 'kinds', 'min-importance'],
  }),
  command('thesis sources get', { values: ['id'] }),
  command('thesis sources set', { values: ['id', 'alva', 'mine'] }),
  command('thesis update', {
    values: [
      'id',
      'request-id',
      'expected-author-version-id',
      'body',
      'body-file',
      'entity-ids',
      'entity-stances',
      'medias',
      'visibility',
      'track-return',
      'archived',
    ],
    booleans: ['body-stdin', 'confirm-end-paid-renewals'],
  }),
  command('thesis rewrite', {
    values: ['body', 'body-file', 'mode'],
    booleans: ['body-stdin'],
  }),

  command('service-account create', { values: ['name'] }),
  command('service-account list'),
  command('service-account delete', { values: ['id'] }),
  command('service-account grant', {
    values: ['id', 'path', 'permission'],
  }),
  command('service-account revoke', { values: ['id', 'grant-id'] }),

  command('feed list', { values: ['limit', 'cursor', 'status'] }),
  command('feed stop', { values: ['id'] }),
  command('feed resume', { values: ['id'] }),
  command('feed delete', { values: ['id'] }),
  command('feed set-visibility', { values: ['id', 'visibility'] }),

  command('automation list', {
    values: ['limit', 'cursor', 'status'],
    booleans: ['json'],
  }),
  command('automation inspect', {
    values: ['id'],
    booleans: ['json'],
  }),
  command('automation publish', {
    values: [
      'name',
      'version',
      'cronjob-id',
      'view-json',
      'description',
      'changelog',
      'agent-type',
    ],
    booleans: ['skip-auto-trigger'],
  }),
  command('automation update', {
    values: [
      'id',
      'version',
      'cronjob-id',
      'description',
      'changelog',
      'agent-type',
    ],
    booleans: ['trigger'],
  }),
  command('automation delivery'),
  command('automation delivery get', { values: ['id'] }),
  command('automation delivery update', {
    values: ['id', 'alva-channel-ids'],
    booleans: ['email-enabled'],
  }),
  command('automation stop', { values: ['id'] }),
  command('automation resume', { values: ['id'] }),
  command('automation delete', { values: ['id'] }),

  command('credits wallet'),
  command('x'),
  command('x status'),
  command('x following', { values: ['limit', 'cursor'] }),
  command('x posts', { values: ['limit', 'cursor'] }),
  command('for-you'),
  command('for-you list', {
    values: ['limit', 'cursor', 'newer-than', 'feed-id'],
  }),
  command('for-you theses', { values: ['limit', 'cursor'] }),
  command('credits items', {
    values: ['last', 'start', 'end', 'session-id', 'first', 'after'],
    booleans: ['today'],
  }),

  command('playbooks trending', {
    values: ['keyword', 'tags', 'tag', 'sort', 'limit', 'cursor', 'current'],
    booleans: ['json'],
  }),
  command('playbooks set-visibility', {
    values: ['name', 'visibility'],
    booleans: ['confirm-end-paid-renewals'],
  }),
  command('playbooks get', {
    values: ['ids', 'id', 'ref'],
    booleans: ['json'],
  }),
  command('playbooks list', {
    values: ['owner', 'limit', 'cursor'],
    booleans: ['json', 'all'],
  }),
  command('playbooks mine', {
    values: ['filter', 'limit', 'cursor'],
    booleans: ['json', 'all'],
  }),

  ...lakeCommands(true).map(([path, opts]) => command(path, opts)),

  command('functions allowance'),
  command('functions allowance get', { values: ['playbook-id'] }),
  command('functions allowance list'),
  command('functions allowance create', {
    values: ['playbook-id', 'amount'],
  }),
  command('functions allowance revoke', { values: ['playbook-id'] }),
  command('functions register', {
    values: [
      'playbook-id',
      'function-name',
      'entry-script-path',
      'params-schema',
      'params-schema-file',
      // Retained, with clear-run-as below, so the handler can say run-as is
      // retired for functions instead of reporting an unknown flag.
      'run-as-service-account',
    ],
    booleans: ['allow-charges', 'clear-run-as'],
  }),
  command('functions list', { values: ['playbook-id'] }),
  command('functions delete', {
    values: ['playbook-id', 'function-name'],
  }),
  command('functions invoke', {
    values: ['playbook-id', 'function-name', 'params'],
  }),

  command('release feed', {
    values: [
      'name',
      'version',
      'cronjob-id',
      'view-json',
      'description',
      'changelog',
      'agent-type',
    ],
    booleans: ['skip-auto-trigger'],
  }),
  command('release playbook-draft', {
    values: [
      'name',
      'display-name',
      'description',
      'feeds',
      'trading-symbols',
      'skill-id',
      'tags',
    ],
  }),
  command('release playbook', {
    values: ['name', 'version', 'feeds', 'changelog', 'readme-url'],
    booleans: ['bypass-lint', 'confirm-bundled-feed-exposure'],
  }),
  command('lint playbook', {
    values: ['format'],
    positionals: ['file argument'],
  }),

  command('secrets create', { values: ['name', 'value'] }),
  command('secrets list'),
  command('secrets get', { values: ['name'] }),
  command('secrets update', { values: ['name', 'value'] }),
  command('secrets delete', { values: ['name'] }),

  command('sdk doc', { values: ['name'] }),
  command('sdk partitions'),
  command('sdk partition-summary', { values: ['partition'] }),

  command('data-skills list', { booleans: ['json'] }),
  command('data-skills summary', {
    booleans: ['json'],
    positionals: ['skill name'],
  }),
  command('data-skills discover', {
    booleans: ['json'],
    values: ['context'],
    positionals: ['query'],
  }),
  command('data-skills endpoint', {
    booleans: ['json'],
    positionals: ['skill name', 'endpoint file'],
  }),

  command('skillhub list', {
    values: ['tag', 'username'],
    booleans: ['json'],
  }),
  command('skillhub tags', { booleans: ['json'] }),
  command('skillhub get', {
    booleans: ['json'],
    positionals: ['playbook skill identifier'],
  }),
  command('skillhub file', {
    booleans: ['json'],
    positionals: ['playbook skill identifier', 'file path'],
  }),

  command('notification-history list-feed', {
    values: [
      'username',
      'name',
      'delivery-provider',
      // Retained so the handler can emit the existing rename guidance.
      'channel',
      'status',
      'since',
      'first',
      'cursor',
    ],
  }),
  command('notification-preferences list'),
  command('notification-preferences enable-session-completed'),
  command('notification-preferences disable-session-completed'),

  command('feedback submit', {
    values: [
      'source',
      'category',
      'severity',
      'summary',
      'details',
      'evidence-json',
      'context-json',
      // Retained so the handler can emit the existing migration guidance.
      'dedupe-key',
    ],
  }),

  command('subscriptions follow-playbook', {
    values: ['username', 'name'],
  }),
  command('subscriptions unfollow-playbook', {
    values: ['username', 'name'],
  }),
  command('subscriptions subscribe-feed', {
    values: ['username', 'name'],
  }),
  command('subscriptions unsubscribe-feed', {
    values: ['username', 'name'],
  }),
  command('subscriptions list', { values: ['first', 'cursor'] }),
  command('subscriptions follows', { values: ['limit', 'cursor'] }),
  command('subscriptions subscribe', {
    values: ['feed-ids', 'channel-id', 'playbook-ids'],
  }),
  command('subscriptions unsubscribe', {
    values: ['feed-ids', 'playbook-ids'],
  }),

  command('alert list', {
    values: ['first', 'cursor'],
    booleans: ['json'],
  }),
  command('alert follows', { values: ['limit', 'cursor'] }),
  command('alert enable', {
    values: [
      'automation',
      'automation-ids',
      'channel-id',
      'playbook',
      'playbook-ids',
    ],
  }),
  command('alert disable', {
    values: ['automation', 'automation-ids', 'playbook', 'playbook-ids'],
  }),
  command('alert group'),
  command('alert group list', {
    values: ['session-id'],
    booleans: ['json'],
  }),
  command('alert group enable', {
    values: ['automation', 'automation-ids', 'channel-id', 'session-id'],
  }),
  command('alert group disable', {
    values: ['automation', 'automation-ids', 'channel-id', 'session-id'],
  }),
  command('alert history', {
    values: [
      'automation',
      'automation-id',
      'playbook',
      'playbook-ids',
      'delivery-provider',
      // Retained so the handler can emit the existing rename guidance.
      'channel',
      'status',
      'since',
      'first',
      'cursor',
    ],
  }),
  command('alert preferences'),
  command('alert enable-session-completed'),
  command('alert disable-session-completed'),

  command('remix', {
    values: ['child-username', 'child-name', 'parents'],
  }),
  command('arrays'),
  command('arrays token'),
  command('arrays token ensure'),
  command('arrays token status'),

  command('portfolio accounts'),
  command('portfolio summary', { values: ['account-id'] }),
  command('portfolio activities', {
    values: ['account-id', 'limit', 'page-token'],
  }),

  command('markets narrative', { values: ['ticker'] }),
  command('markets watchlist'),
  command('markets watchlist list', { values: ['limit', 'cursor'] }),
  command('markets watchlist add', { values: ['tickers', 'kind'] }),
  command('markets watchlist remove', { values: ['tickers', 'kind'] }),
  command('markets earnings', {
    values: ['ticker', 'event', 'fiscal-year', 'fiscal-quarter'],
  }),
  command('people search', { values: ['query', 'kind', 'limit'] }),
  command('people follows'),
  command('people follows list', { values: ['kind', 'limit', 'cursor'] }),
  command('people follows theses', { values: ['cursor', 'sync-token'] }),
  command('people follows follow', { values: ['kind', 'id'] }),
  command('people follows unfollow', { values: ['kind', 'id'] }),

  command('trading-pairs search', {
    values: [
      'symbol',
      'market',
      'instrument-type',
      'underlying-type',
      'quote',
      'limit',
    ],
    booleans: ['json'],
  }),
  command('trading-pairs resolve', {
    values: [
      'pair',
      'symbol',
      'market',
      'instrument-type',
      'underlying-type',
      'quote',
    ],
    booleans: ['json'],
  }),

  command('trading accounts'),
  command('trading portfolio', { values: ['account-id'] }),
  command('trading orders', {
    values: ['account-id', 'origin', 'source', 'since', 'limit'],
  }),
  command('trading subscriptions', { values: ['account-id'] }),
  command('trading equity-history', {
    values: ['account-id', 'range', 'timeframe', 'since-ms', 'until-ms'],
  }),
  command('trading risk-rules'),
  command('trading subscribe', {
    values: [
      'account-id',
      'source-username',
      'source-feed',
      'signal-source-id',
      'playbook-id',
      'playbook-version',
    ],
    booleans: ['execute-latest'],
  }),
  command('trading unsubscribe', { values: ['subscription-id'] }),
  command('trading execute', {
    values: [
      'account-id',
      'instruction',
      'idempotency-key',
      // Retained so the handler can name their replacement.
      'signal',
      'source-username',
      'source-feed',
    ],
    booleans: ['dry-run'],
  }),
  command('trading update-risk-rules', {
    values: [
      'max-single-order-value',
      'max-single-order-enabled',
      'max-daily-turnover-value',
      'max-daily-turnover-enabled',
      'max-daily-orders-value',
      'max-daily-orders-enabled',
    ],
  }),
  // Hosted trading in alxd with a key the user authorized for a scheduled
  // task (alva-ai/alxd#19). The embedded catalog has the same paths.
  command('trading keys'),
  command('trading keys list'),
  command('trading keys describe', { values: ['key-id', 'account-id'] }),
  command('trading keys orders'),
  command('trading keys orders preview', {
    values: ['key-id', 'account-id', 'order', 'order-file', 'leverage'],
    booleans: ['open-short'],
  }),
  command('trading keys orders place', {
    values: [
      'key-id',
      'account-id',
      'order',
      'order-file',
      'leverage',
      'idempotency-key',
    ],
    booleans: ['open-short'],
  }),
  command('trading keys orders list', {
    values: ['key-id', 'account-id', 'limit'],
  }),
  command('trading keys orders get', {
    values: ['key-id', 'account-id', 'order-id'],
  }),
  command('trading keys orders cancel', {
    values: ['key-id', 'account-id', 'order-id', 'idempotency-key'],
  }),
  command('trading keys stops'),
  command('trading keys stops set', {
    values: ['key-id', 'account-id', 'pair', 'stop-price'],
  }),
  command('trading keys stops remove', {
    values: ['key-id', 'account-id', 'pair'],
  }),

  command('broker', { passthrough: true }),
];
