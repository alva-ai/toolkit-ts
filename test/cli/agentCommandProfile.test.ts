import { describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { parseCommand } from '../../src/cli/commandSchema.js';
import { parseEmbeddedCommand } from '../../src/cli/embeddedCommandSchema.js';
import { embeddedCommandArgv } from '../../src/cli/agentCommandDefinitions.js';
import { agentHelpFor } from '../../src/cli/agentHelp.js';
import * as embeddedDispatch from '../../src/cli/embeddedDispatch.js';
import { AlvaClient } from '../../src/client.js';

describe('Slim Alva Agent command profile', () => {
  it('keeps embedded catalog modules out of the system CLI dependency path', () => {
    for (const relativePath of [
      '../../src/cli/index.ts',
      '../../src/cli/dispatch.ts',
      '../../src/cli/commandSchema.ts',
    ]) {
      const source = readFileSync(
        new URL(relativePath, import.meta.url),
        'utf8'
      );
      expect(source).not.toMatch(
        /embeddedCommand|embeddedDispatch|agentCommandDefinitions|agentHelp/
      );
    }
  });

  it('publishes a unique leaf inventory for exhaustive safety smokes', () => {
    expect(embeddedDispatch.ALPI_ALVA_COMMAND_PATHS).toHaveLength(174);
    for (const leaf of [
      'lake summary',
      'lake datasets list',
      'lake datasets create',
      'lake records write',
      'lake records list',
      'lake objects put',
      'lake objects get',
      'lake query',
    ]) {
      expect(embeddedDispatch.ALPI_ALVA_COMMAND_PATHS).toContain(leaf);
    }
    for (const leaf of [
      'list',
      'describe',
      'orders preview',
      'orders place',
      'orders list',
      'orders get',
      'orders cancel',
      'stops set',
      'stops remove',
    ]) {
      expect(embeddedDispatch.ALPI_ALVA_COMMAND_PATHS).toContain(
        `trading keys ${leaf}`
      );
    }
    for (const leaf of [
      'markets watchlist list',
      'markets watchlist add',
      'markets watchlist remove',
      'people search',
      'people follows list',
      'people follows theses',
      'people follows follow',
      'people follows unfollow',
    ]) {
      expect(embeddedDispatch.ALPI_ALVA_COMMAND_PATHS).toContain(leaf);
    }
    expect(embeddedDispatch.ALPI_ALVA_COMMAND_PATHS).toContain('thesis list');
    expect(embeddedDispatch.ALPI_ALVA_COMMAND_PATHS).toContain(
      'thesis related'
    );
    for (const leaf of [
      'archive',
      'star',
      'unstar',
      'set-signal-enabled',
      'signal-preferences get',
      'signal-preferences set',
      'sources get',
      'sources set',
      'automations list',
      'automations attach',
      'automations detach',
    ]) {
      expect(embeddedDispatch.ALPI_ALVA_COMMAND_PATHS).toContain(
        `thesis ${leaf}`
      );
    }
    for (const leaf of ['close', 'delete', 'version delete', 'restore']) {
      expect(embeddedDispatch.ALPI_ALVA_COMMAND_PATHS).not.toContain(
        `thesis ${leaf}`
      );
    }
    expect(embeddedDispatch.ALPI_ALVA_COMMAND_PATHS).toContain(
      'company-news create'
    );
    expect(embeddedDispatch.ALPI_ALVA_COMMAND_PATHS).toContain('for-you list');
    expect(embeddedDispatch.ALPI_ALVA_COMMAND_PATHS).toContain(
      'for-you theses'
    );
    expect(embeddedDispatch.ALPI_ALVA_COMMAND_PATHS).toContain('schedule put');
    for (const leaf of [
      'decide',
      'forward',
      'send',
      'pending',
      'briefed',
      'status',
    ]) {
      expect(embeddedDispatch.ALPI_ALVA_COMMAND_PATHS).toContain(
        `steward ${leaf}`
      );
    }
    for (const removed of ['stage', 'reconcile', 'finalize']) {
      expect(embeddedDispatch.ALPI_ALVA_COMMAND_PATHS).not.toContain(
        `steward ${removed}`
      );
    }
    expect(embeddedDispatch.ALPI_ALVA_COMMAND_PATHS).toHaveLength(
      new Set(embeddedDispatch.ALPI_ALVA_COMMAND_PATHS).size
    );
    expect(embeddedDispatch.ALPI_ALVA_COMMAND_PATHS).toContain(
      'account whoami'
    );
    expect(embeddedDispatch.ALPI_ALVA_COMMAND_PATHS).toContain(
      'automation delivery get'
    );
    expect(embeddedDispatch.ALPI_ALVA_COMMAND_PATHS).toContain(
      'automation delivery update'
    );
    expect(embeddedDispatch.ALPI_ALVA_COMMAND_PATHS).toContain('thesis create');
    expect(embeddedDispatch.ALPI_ALVA_COMMAND_PATHS).toContain(
      'thesis asset-candidates'
    );
    expect(embeddedDispatch.ALPI_ALVA_COMMAND_PATHS).toContain('thesis return');
    expect(embeddedDispatch.ALPI_ALVA_COMMAND_PATHS).toContain(
      'thesis watchpoints'
    );
    expect(embeddedDispatch.ALPI_ALVA_COMMAND_PATHS).toContain(
      'thesis overview get'
    );
    expect(embeddedDispatch.ALPI_ALVA_COMMAND_PATHS).toContain(
      'thesis overview refresh'
    );
    expect(embeddedDispatch.ALPI_ALVA_COMMAND_PATHS).toContain(
      'thesis version get'
    );
    expect(embeddedDispatch.ALPI_ALVA_COMMAND_PATHS).toContain(
      'thesis signals'
    );
    expect(embeddedDispatch.ALPI_ALVA_COMMAND_PATHS).toContain(
      'thesis set-visibility'
    );
    expect(embeddedDispatch.ALPI_ALVA_COMMAND_PATHS).toContain(
      'automation runs logs'
    );
    expect(embeddedDispatch.ALPI_ALVA_COMMAND_PATHS).toContain(
      'trading broker'
    );
    expect(embeddedDispatch.ALPI_ALVA_COMMAND_PATHS).not.toContain(
      'feedback submit'
    );
    expect(embeddedDispatch.ALPI_ALVA_COMMAND_PATHS).not.toContain(
      'playbooks screenshot'
    );
    expect(embeddedDispatch.ALPI_ALVA_COMMAND_PATHS).not.toContain('sdk doc');
    expect(embeddedDispatch).not.toHaveProperty('dispatchCli');
    expect(embeddedDispatch).not.toHaveProperty('HELP_TEXT');
  });

  it('exposes regrouped account and playbook commands', () => {
    const whoami = parseEmbeddedCommand(['account', 'whoami']);
    expect(embeddedCommandArgv(whoami)).toEqual(['whoami']);

    const draft = parseEmbeddedCommand([
      'playbooks',
      'draft',
      '--name',
      'pulse',
      '--display-name',
      'Market Pulse',
      '--feeds',
      '[]',
    ]);
    expect(embeddedCommandArgv(draft)).toEqual([
      'release',
      'playbook-draft',
      '--name',
      'pulse',
      '--display-name',
      'Market Pulse',
      '--feeds',
      '[]',
    ]);
  });

  it('keeps per-Automation delivery controls under the unified product tree', () => {
    const get = parseEmbeddedCommand([
      'automation',
      'delivery',
      'get',
      '--id',
      '42',
    ]);
    expect(embeddedCommandArgv(get)).toEqual([
      'automation',
      'delivery',
      'get',
      '--id',
      '42',
    ]);

    const update = parseEmbeddedCommand([
      'automation',
      'delivery',
      'update',
      '--id',
      '42',
      '--no-email-enabled',
    ]);
    expect(embeddedCommandArgv(update)).toEqual([
      'automation',
      'delivery',
      'update',
      '--id',
      '42',
      '--no-email-enabled',
    ]);
  });

  it('rejects legacy-only and removed commands in the Agent profile', () => {
    for (const argv of [
      ['whoami'],
      ['deploy', 'list'],
      ['sdk', 'partitions'],
      ['arrays', 'token', 'status'],
      ['feedback', 'submit'],
      ['playbooks', 'screenshot', '--url', '/p'],
      ['trading', 'portfolio'],
      ['trading', 'update-risk-rules'],
    ]) {
      expect(() => parseEmbeddedCommand(argv)).toThrow(
        /Unknown command|Unknown subcommand/
      );
    }
  });

  it('keeps the terminal profile unchanged', () => {
    expect(parseCommand(['whoami']).path).toEqual(['whoami']);
    expect(parseCommand(['deploy', 'list']).path).toEqual(['deploy', 'list']);
    expect(parseCommand(['sdk', 'partitions']).path).toEqual([
      'sdk',
      'partitions',
    ]);
    expect(parseCommand(['feedback', 'submit']).path).toEqual([
      'feedback',
      'submit',
    ]);
  });

  it('keeps terminal-only stdin arguments out of the Agent profile', () => {
    expect(parseCommand(['run', '--args-stdin']).flags).toEqual({
      'args-stdin': 'true',
    });
    expect(() => parseEmbeddedCommand(['run', '--args-stdin'])).toThrow(
      /--args-stdin is not supported/
    );
    expect(agentHelpFor(['run', '--help'])).not.toContain('--args-stdin');
    for (const leaf of ['set', 'remove']) {
      const help = agentHelpFor(['trading', 'keys', 'stops', leaf, '--help']);
      expect(help).toContain('the old stop may still rest there');
      expect(help).toContain('stop.pending is\n           false');
      expect(help).toContain('never repeat an older change');
    }
  });

  it('moves portfolio reads out of trading', () => {
    for (const path of [
      ['portfolio', 'accounts'],
      ['portfolio', 'summary'],
      ['portfolio', 'activities'],
      ['portfolio', 'orders'],
      ['portfolio', 'equity-history'],
    ]) {
      expect(parseEmbeddedCommand(path).path).toEqual(path);
    }

    const orders = parseEmbeddedCommand([
      'portfolio',
      'orders',
      '--account-id',
      '42',
    ]);
    expect(embeddedCommandArgv(orders)).toEqual([
      'trading',
      'orders',
      '--account-id',
      '42',
    ]);

    const history = parseEmbeddedCommand([
      'portfolio',
      'equity-history',
      '--account-id',
      '42',
    ]);
    expect(embeddedCommandArgv(history)).toEqual([
      'trading',
      'equity-history',
      '--account-id',
      '42',
    ]);
  });

  it('elevates shared execution prerequisites above Signal and Broker', () => {
    expect(
      embeddedCommandArgv(parseEmbeddedCommand(['trading', 'accounts']))
    ).toEqual(['trading', 'accounts']);
    expect(
      embeddedCommandArgv(parseEmbeddedCommand(['trading', 'risk-rules']))
    ).toEqual(['trading', 'risk-rules']);
  });

  it('isolates legacy Signal commands and removes execute-latest', () => {
    const subscribe = parseEmbeddedCommand([
      'trading',
      'signals',
      'subscriptions',
      'subscribe',
      '--account-id',
      '42',
      '--source-username',
      'alice',
      '--source-feed',
      'signals',
      '--playbook-id',
      '7',
      '--playbook-version',
      'v1.0.0',
    ]);
    expect(embeddedCommandArgv(subscribe).slice(0, 2)).toEqual([
      'trading',
      'subscribe',
    ]);

    expect(() =>
      parseEmbeddedCommand([
        'trading',
        'signals',
        'subscriptions',
        'subscribe',
        '--execute-latest',
      ])
    ).toThrow(/--execute-latest is not supported/);
  });

  it('defaults Signal execution to dry-run and requires --live to remove it', () => {
    const safe = parseEmbeddedCommand([
      'trading',
      'signals',
      'execute',
      '--account-id',
      '42',
      '--signal',
      '{}',
    ]);
    expect(embeddedCommandArgv(safe)).toEqual([
      'trading',
      'execute',
      '--account-id',
      '42',
      '--signal',
      '{}',
      '--dry-run',
    ]);

    const live = parseEmbeddedCommand([
      'trading',
      'signals',
      'execute',
      '--account-id',
      '42',
      '--signal',
      '{}',
      '--live',
    ]);
    expect(embeddedCommandArgv(live)).not.toContain('--dry-run');
  });

  it('keeps playbook social targets out of the alert tree', () => {
    expect(() =>
      parseEmbeddedCommand(['alert', 'enable', '--playbook', 'alice/momentum'])
    ).toThrow(/--playbook is not supported/);
  });

  it('omits local-file flags', () => {
    for (const argv of [
      ['fs', 'write', '--path', '~/x', '--file', './x'],
      ['run', '--local-file', './x.js'],
      [
        'playbooks',
        'functions',
        'register',
        '--params-schema-file',
        './schema.json',
      ],
    ]) {
      expect(() => parseEmbeddedCommand(argv)).toThrow(/is not supported/);
    }
  });

  it('preserves every broker token after the nested prefix', () => {
    const parsed = parseEmbeddedCommand([
      'trading',
      'broker',
      'order',
      'place',
      '--profile',
      'venue-native',
      '--future-flag',
    ]);
    expect(embeddedCommandArgv(parsed)).toEqual([
      'broker',
      'order',
      'place',
      '--profile',
      'venue-native',
      '--future-flag',
    ]);
  });

  it('passes automation create --end-at and --max-runs to the producer', async () => {
    const client = new AlvaClient({ apiKey: 'key' });
    const producer = {
      id: 'cronjob_0a',
      endsAt: '2026-12-31T00:00:00Z',
      maxRuns: 48,
    };
    client.deploy.create = vi.fn().mockResolvedValue(producer);
    client.automation.publish = vi
      .fn()
      .mockResolvedValue({ id: 'automation_0b' });
    const result = await embeddedDispatch.dispatch(client, [
      'automation',
      'create',
      '--name',
      'nvda-watch',
      '--path',
      '~/feeds/nvda/v1/src/index.js',
      '--cron',
      '0 * * * *',
      '--version',
      '1',
      '--end-at',
      '2026-12-31T00:00:00Z',
      '--max-runs',
      '48',
    ]);
    expect(client.deploy.create).toHaveBeenCalledWith(
      expect.objectContaining({
        endsAt: '2026-12-31T00:00:00.000Z',
        maxRuns: 48,
      })
    );
    expect(result).toMatchObject({ producer });
  });

  it('routes data-skills discover with its query and context', async () => {
    const client = new AlvaClient({ apiKey: 'key' });
    const discovery = { result: 'NO_MATCH', endpoints: [], skills: [] };
    client.dataSkills.discover = vi.fn().mockResolvedValue(discovery);
    const out = await embeddedDispatch.dispatch(client, [
      'data-skills',
      'discover',
      'q',
      '--context',
      'c',
      '--json',
    ]);
    expect(client.dataSkills.discover).toHaveBeenCalledWith({
      query: 'q',
      context: 'c',
    });
    expect(out).toEqual(discovery);
  });
});
