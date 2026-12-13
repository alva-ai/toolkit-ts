import type {
  CommandDefinition,
  CommandOptions,
  FlagKind,
} from './commandDefinitions.js';

export type EmbeddedCommandAction =
  | 'schedule-self'
  | 'steward-self'
  | 'automation-create'
  | 'automation-inspect'
  | 'automation-update'
  | 'automation-delete'
  | 'automation-pause'
  | 'automation-resume'
  | 'automation-trigger'
  | 'automation-set-visibility'
  | 'automation-runs-list'
  | 'automation-runs-status'
  | 'automation-runs-logs'
  | 'notification-set-preference'
  | 'signal-execute';

export interface EmbeddedCommandDefinition extends CommandDefinition {
  readonly targetPath?: readonly string[];
  readonly action?: EmbeddedCommandAction;
}

function embeddedCommand(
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
  for (const name of values) flags[name] = 'value';
  for (const name of booleans) {
    if (flags[name] !== undefined) {
      throw new Error(
        `Embedded CLI flag --${name} has conflicting definitions`
      );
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

function route(
  path: string,
  target: string,
  options: CommandOptions = {}
): EmbeddedCommandDefinition {
  return {
    ...embeddedCommand(path, options),
    targetPath: target.split(' '),
  };
}

function action(
  path: string,
  options: CommandOptions,
  actionName: EmbeddedCommandAction
): EmbeddedCommandDefinition {
  return { ...embeddedCommand(path, options), action: actionName };
}

/**
 * The complete in-process Alpi Alva command contract.
 *
 * Keep every flag and positional explicit: the embedded dispatch must not
 * inherit aliases or command behavior from the system Alva CLI catalog.
 */
export const EMBEDDED_COMMAND_DEFINITIONS: readonly EmbeddedCommandDefinition[] =
  [
    action('schedule list', {}, 'schedule-self'),
    action(
      'schedule put',
      {
        values: [
          'name',
          'message',
          'after',
          'at',
          'every',
          'cron',
          'timezone',
          'starts-at',
          'until',
          'max-occurrences',
        ],
      },
      'schedule-self'
    ),
    action('schedule pause', { values: ['name'] }, 'schedule-self'),
    action('schedule resume', { values: ['name'] }, 'schedule-self'),
    action('schedule delete', { values: ['name'] }, 'schedule-self'),
    action(
      'steward decide',
      { values: ['delivery-id', 'decision', 'reason'] },
      'steward-self'
    ),
    action(
      'steward forward',
      { values: ['delivery-id', 'request-id'] },
      'steward-self'
    ),
    action(
      'steward send',
      { values: ['body', 'delivery-ids', 'request-id', 'digest-run-id'] },
      'steward-self'
    ),
    action(
      'steward pending',
      { values: ['since', 'until', 'digest-run-id'] },
      'steward-self'
    ),
    action(
      'steward briefed',
      { values: ['delivery-ids', 'digest-run-id'] },
      'steward-self'
    ),
    action('steward status', { values: ['digest-run-id'] }, 'steward-self'),
    route('company-news create', 'company-news create', {
      values: ['name', 'tickers', 'initial-lookback-hours', 'page-size'],
    }),
    route('thesis create', 'thesis create', {
      values: [
        'request-id',
        'images',
        'body',
        'entity-ids',
        'entity-stances',
        'tickers',
        'visibility',
        'track-return',
        'signal-kinds',
        'signal-min-importance',
      ],
    }),
    route('thesis asset-candidates', 'thesis asset-candidates', {
      values: ['text', 'entity-ids', 'tickers', 'thesis-id'],
      booleans: ['no-discovery'],
    }),
    route('thesis return', 'thesis return', {
      values: ['id'],
      booleans: ['detail'],
    }),
    route('thesis watchpoints', 'thesis watchpoints', { values: ['id'] }),
    route('thesis trade-mode get', 'thesis trade-mode get', { values: ['id'] }),
    route('thesis trade-mode set', 'thesis trade-mode set', {
      values: ['id', 'mode'],
    }),
    route('thesis trader get', 'thesis trader get', { values: ['id'] }),
    route('thesis trader enable', 'thesis trader enable', { values: ['id'] }),
    route('thesis trader pause', 'thesis trader pause', { values: ['id'] }),
    route('thesis trader resume', 'thesis trader resume', { values: ['id'] }),
    route('thesis trader disable', 'thesis trader disable', {
      values: ['id'],
    }),
    route('thesis automations list', 'thesis automations list', {
      values: ['id', 'first', 'cursor'],
    }),
    route('thesis automations attach', 'thesis automations attach', {
      // --cronjob parses only to be refused with its recovery advice.
      values: ['id', 'automation', 'cronjob'],
    }),
    route('thesis automations detach', 'thesis automations detach', {
      // --cronjob parses only to be refused with its recovery advice.
      values: ['id', 'automation', 'cronjob'],
    }),
    route('thesis proposals list', 'thesis proposals list', {
      values: ['id', 'first', 'cursor'],
    }),
    route('thesis proposals accept', 'thesis proposals accept', {
      values: ['id', 'proposal'],
    }),
    route('thesis proposals decline', 'thesis proposals decline', {
      values: ['id', 'proposal'],
    }),
    route('thesis list', 'thesis list', {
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
    route('thesis related', 'thesis related', {
      values: ['id', 'first', 'cursor'],
    }),
    route('thesis get', 'thesis get', { values: ['id', 'number'] }),
    route('thesis version list', 'thesis version list', {
      values: ['id', 'first', 'cursor'],
    }),
    route('thesis version get', 'thesis version get', {
      values: ['author-version-id', 'number', 'version'],
    }),
    route('thesis signals', 'thesis signals', {
      values: ['id', 'first', 'cursor'],
    }),
    route('thesis set-visibility', 'thesis set-visibility', {
      values: ['id', 'visibility'],
      booleans: ['confirm-end-paid-renewals'],
    }),
    route('thesis archive', 'thesis archive', {
      values: ['id', 'request-id', 'note', 'expected-author-version-id'],
    }),
    route('thesis star', 'thesis star', { values: ['id'] }),
    route('thesis unstar', 'thesis unstar', { values: ['id'] }),
    route('thesis set-signal-enabled', 'thesis set-signal-enabled', {
      values: ['id', 'enabled'],
    }),
    route('thesis signal-preferences get', 'thesis signal-preferences get', {
      values: ['id'],
    }),
    route('thesis signal-preferences set', 'thesis signal-preferences set', {
      values: ['id', 'kinds', 'min-importance'],
    }),
    route('thesis sources get', 'thesis sources get', { values: ['id'] }),
    route('thesis sources set', 'thesis sources set', {
      values: ['id', 'alva', 'mine'],
    }),
    route('thesis update', 'thesis update', {
      values: [
        'id',
        'request-id',
        'expected-author-version-id',
        'body',
        'entity-ids',
        'entity-stances',
        'medias',
        'visibility',
        'track-return',
        'archived',
      ],
      booleans: ['confirm-end-paid-renewals'],
    }),
    route('thesis rewrite', 'thesis rewrite', { values: ['body', 'mode'] }),
    route('account whoami', 'whoami'),
    route('account credits wallet', 'credits wallet'),
    route('account credits items', 'credits items', {
      values: ['last', 'start', 'end', 'session-id', 'first', 'after'],
      booleans: ['today'],
    }),
    route('account secrets create', 'secrets create', {
      values: ['name', 'value'],
    }),
    route('account secrets list', 'secrets list'),
    route('account secrets get', 'secrets get', { values: ['name'] }),
    route('account secrets update', 'secrets update', {
      values: ['name', 'value'],
    }),
    route('account secrets delete', 'secrets delete', { values: ['name'] }),
    route('account notifications preferences', 'notification-preferences list'),
    action(
      'account notifications set-preference',
      { values: ['session-completed'] },
      'notification-set-preference'
    ),
    route('account service-accounts create', 'service-account create', {
      values: ['name'],
    }),
    route('account service-accounts list', 'service-account list'),
    route('account service-accounts delete', 'service-account delete', {
      values: ['id'],
    }),
    route('account service-accounts grant', 'service-account grant', {
      values: ['id', 'path', 'permission'],
    }),
    route('account service-accounts revoke', 'service-account revoke', {
      values: ['id', 'grant-id'],
    }),
    route('fs read', 'fs read', { values: ['path', 'offset', 'size'] }),
    route('fs write', 'fs write', {
      values: ['path', 'data'],
      booleans: ['mkdir-parents', 'append'],
    }),
    route('fs stat', 'fs stat', { values: ['path'] }),
    route('fs readdir', 'fs readdir', {
      values: ['path'],
      booleans: ['recursive'],
    }),
    route('fs mkdir', 'fs mkdir', { values: ['path'] }),
    route('fs remove', 'fs remove', {
      values: ['path'],
      booleans: ['recursive'],
    }),
    route('fs rename', 'fs rename', { values: ['old-path', 'new-path'] }),
    route('fs copy', 'fs copy', { values: ['src-path', 'dst-path'] }),
    route('fs symlink', 'fs symlink', { values: ['target-path', 'link-path'] }),
    route('fs readlink', 'fs readlink', { values: ['path'] }),
    route('fs chmod', 'fs chmod', { values: ['path', 'mode'] }),
    route('fs grant', 'fs grant', {
      values: ['path', 'subject', 'permission'],
    }),
    route('fs revoke', 'fs revoke', {
      values: ['path', 'subject', 'permission'],
    }),
    route('run', 'run', {
      values: [
        'code',
        'entry-path',
        'working-dir',
        'args',
        'max-heap-size-mb',
        'timeout-ms',
      ],
    }),
    route('data-skills list', 'data-skills list', { booleans: ['json'] }),
    route('data-skills summary', 'data-skills summary', {
      booleans: ['json'],
      positionals: ['skill name'],
    }),
    route('data-skills discover', 'data-skills discover', {
      booleans: ['json'],
      values: ['context'],
      positionals: ['query'],
    }),
    route('data-skills endpoint', 'data-skills endpoint', {
      booleans: ['json'],
      positionals: ['skill name', 'endpoint file'],
    }),
    route('skillhub list', 'skillhub list', {
      values: ['tag', 'username'],
      booleans: ['json'],
    }),
    route('skillhub tags', 'skillhub tags', { booleans: ['json'] }),
    route('skillhub get', 'skillhub get', {
      booleans: ['json'],
      positionals: ['playbook skill identifier'],
    }),
    route('skillhub file', 'skillhub file', {
      booleans: ['json'],
      positionals: ['playbook skill identifier', 'file path'],
    }),
    route('markets narrative', 'markets narrative', { values: ['ticker'] }),
    route('markets earnings', 'markets earnings', {
      values: ['ticker', 'event', 'fiscal-year', 'fiscal-quarter'],
    }),
    route('markets watchlist list', 'markets watchlist list', {
      values: ['limit', 'cursor'],
    }),
    route('markets watchlist add', 'markets watchlist add', {
      values: ['tickers', 'kind'],
    }),
    route('markets watchlist remove', 'markets watchlist remove', {
      values: ['tickers', 'kind'],
    }),
    route('people search', 'people search', {
      values: ['query', 'kind', 'limit'],
    }),
    route('people follows list', 'people follows list', {
      values: ['kind', 'limit', 'cursor'],
    }),
    route('people follows theses', 'people follows theses', {
      values: ['cursor', 'sync-token'],
    }),
    route('people follows follow', 'people follows follow', {
      values: ['kind', 'id'],
    }),
    route('people follows unfollow', 'people follows unfollow', {
      values: ['kind', 'id'],
    }),
    route('trading-pairs search', 'trading-pairs search', {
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
    route('trading-pairs resolve', 'trading-pairs resolve', {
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
    action(
      'automation create',
      {
        values: [
          'name',
          'path',
          'cron',
          'version',
          'args',
          'view-json',
          'description',
          'changelog',
          'agent-type',
          'max-heap-size-mb',
          'execution-timeout-seconds',
          'run-as-service-account',
        ],
        booleans: ['push-notify', 'skip-auto-trigger'],
      },
      'automation-create'
    ),
    route('automation list', 'automation list', {
      values: ['limit', 'cursor', 'status'],
      booleans: ['json'],
    }),
    action(
      'automation inspect',
      { values: ['id'], booleans: ['json'] },
      'automation-inspect'
    ),
    action(
      'automation update',
      {
        values: [
          'id',
          'name',
          'cron',
          'version',
          'args',
          'description',
          'changelog',
          'agent-type',
          'max-heap-size-mb',
          'execution-timeout-seconds',
          'run-as-service-account',
        ],
        booleans: ['push-notify', 'clear-run-as'],
      },
      'automation-update'
    ),
    route('automation delivery get', 'automation delivery get', {
      values: ['id'],
    }),
    route('automation delivery update', 'automation delivery update', {
      values: ['id', 'alva-channel-ids'],
      booleans: ['email-enabled'],
    }),
    action('automation delete', { values: ['id'] }, 'automation-delete'),
    action('automation pause', { values: ['id'] }, 'automation-pause'),
    action('automation resume', { values: ['id'] }, 'automation-resume'),
    action('automation trigger', { values: ['id'] }, 'automation-trigger'),
    action(
      'automation set-visibility',
      { values: ['id', 'visibility'] },
      'automation-set-visibility'
    ),
    action(
      'automation runs list',
      { values: ['id', 'first', 'cursor'] },
      'automation-runs-list'
    ),
    action(
      'automation runs status',
      { values: ['id', 'workflow-run-id'] },
      'automation-runs-status'
    ),
    action(
      'automation runs logs',
      { values: ['id', 'run-id'] },
      'automation-runs-logs'
    ),
    route('playbooks trending', 'playbooks trending', {
      values: ['keyword', 'tags', 'tag', 'sort', 'limit', 'cursor', 'current'],
      booleans: ['json'],
    }),
    route('playbooks list', 'playbooks list', {
      values: ['owner', 'limit', 'cursor'],
      booleans: ['json', 'all'],
    }),
    route('playbooks mine', 'playbooks mine', {
      values: ['filter', 'limit', 'cursor'],
      booleans: ['json', 'all'],
    }),
    route('playbooks get', 'playbooks get', {
      values: ['ids', 'id', 'ref'],
      booleans: ['json'],
    }),
    route('playbooks set-visibility', 'playbooks set-visibility', {
      values: ['name', 'visibility'],
      booleans: ['confirm-end-paid-renewals'],
    }),
    route('playbooks draft', 'release playbook-draft', {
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
    route('playbooks release', 'release playbook', {
      values: ['name', 'version', 'feeds', 'changelog', 'readme-url'],
      booleans: ['bypass-lint', 'confirm-bundled-feed-exposure'],
    }),
    route('playbooks lint', 'lint playbook', {
      values: ['format'],
      positionals: ['file argument'],
    }),
    route('playbooks remix', 'remix', {
      values: ['child-username', 'child-name', 'parents'],
    }),
    route('playbooks comments create', 'comments create', {
      values: ['username', 'name', 'content', 'parent-id'],
    }),
    route('playbooks comments pin', 'comments pin', { values: ['comment-id'] }),
    route('playbooks comments unpin', 'comments unpin', {
      values: ['comment-id'],
    }),
    route('playbooks follows list', 'subscriptions follows', {
      values: ['limit', 'cursor'],
    }),
    route('playbooks follows follow', 'subscriptions follow-playbook', {
      values: ['username', 'name'],
    }),
    route('playbooks follows unfollow', 'subscriptions unfollow-playbook', {
      values: ['username', 'name'],
    }),
    route('playbooks functions allowance', 'functions allowance'),
    route('playbooks functions allowance get', 'functions allowance get', {
      values: ['playbook-id'],
    }),
    route('playbooks functions allowance list', 'functions allowance list'),
    route(
      'playbooks functions allowance create',
      'functions allowance create',
      { values: ['playbook-id', 'amount'] }
    ),
    route(
      'playbooks functions allowance revoke',
      'functions allowance revoke',
      { values: ['playbook-id'] }
    ),
    route('playbooks functions register', 'functions register', {
      values: [
        'playbook-id',
        'function-name',
        'entry-script-path',
        'params-schema',
      ],
      booleans: ['allow-charges'],
    }),
    route('playbooks functions list', 'functions list', {
      values: ['playbook-id'],
    }),
    route('playbooks functions delete', 'functions delete', {
      values: ['playbook-id', 'function-name'],
    }),
    route('playbooks functions invoke', 'functions invoke', {
      values: ['playbook-id', 'function-name', 'params'],
    }),
    route('alert list', 'alert list', {
      values: ['first', 'cursor'],
      booleans: ['json'],
    }),
    route('x status', 'x status'),
    route('x following', 'x following', { values: ['limit', 'cursor'] }),
    route('x posts', 'x posts', { values: ['limit', 'cursor'] }),
    route('for-you list', 'for-you list', {
      values: ['limit', 'cursor', 'newer-than', 'feed-id'],
    }),
    route('for-you theses', 'for-you theses', {
      values: ['limit', 'cursor'],
    }),
    route('alert enable', 'alert enable', {
      values: ['automation', 'automation-ids', 'channel-id'],
    }),
    route('alert disable', 'alert disable', {
      values: ['automation', 'automation-ids'],
    }),
    route('alert history', 'alert history', {
      values: [
        'automation',
        'automation-id',
        'delivery-provider',
        'status',
        'since',
        'first',
        'cursor',
      ],
    }),
    route('portfolio accounts', 'portfolio accounts'),
    route('portfolio summary', 'portfolio summary', { values: ['account-id'] }),
    route('portfolio activities', 'portfolio activities', {
      values: ['account-id', 'limit', 'page-token'],
    }),
    route('portfolio orders', 'trading orders', {
      values: ['account-id', 'origin', 'source', 'since', 'limit'],
    }),
    route('portfolio equity-history', 'trading equity-history', {
      values: ['account-id', 'range', 'timeframe', 'since-ms', 'until-ms'],
    }),
    route('trading accounts', 'trading accounts'),
    route('trading risk-rules', 'trading risk-rules'),
    route('trading signals subscriptions list', 'trading subscriptions', {
      values: ['account-id'],
    }),
    route('trading signals subscriptions subscribe', 'trading subscribe', {
      values: [
        'account-id',
        'source-username',
        'source-feed',
        'signal-source-id',
        'playbook-id',
        'playbook-version',
      ],
    }),
    route('trading signals subscriptions unsubscribe', 'trading unsubscribe', {
      values: ['subscription-id'],
    }),
    action(
      'trading signals execute',
      {
        values: [
          'account-id',
          'instruction',
          'idempotency-key',
          'signal',
          'source-username',
          'source-feed',
        ],
        booleans: ['live'],
      },
      'signal-execute'
    ),
    route('trading broker', 'broker', { passthrough: true }),
    // Hosted trading in alxd with a key the user authorized for a scheduled
    // task (alva-ai/alxd#19); the terminal paths, without --order-file.
    route('trading keys list', 'trading keys list'),
    route('trading keys describe', 'trading keys describe', {
      values: ['key-id', 'account-id'],
    }),
    route('trading keys orders preview', 'trading keys orders preview', {
      values: ['key-id', 'account-id', 'order'],
    }),
    route('trading keys orders place', 'trading keys orders place', {
      values: ['key-id', 'account-id', 'order', 'idempotency-key'],
    }),
    route('trading keys orders list', 'trading keys orders list', {
      values: ['key-id', 'account-id', 'limit'],
    }),
    route('trading keys orders get', 'trading keys orders get', {
      values: ['key-id', 'account-id', 'order-id'],
    }),
    route('trading keys orders cancel', 'trading keys orders cancel', {
      values: ['key-id', 'account-id', 'order-id', 'idempotency-key'],
    }),
  ];
