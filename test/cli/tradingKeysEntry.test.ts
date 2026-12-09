import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeV2, problem } from '../fakeV2.js';
import { KEY, OKX_SPOT_ORDER, TRADING_ACCOUNT } from '../tradingKeysV2.js';

// The `alva` entry point (src/cli/index.ts) as a process runs it: argv in,
// stdout and stderr out. A failed placement must leave stderr a JSON
// document a caller can parse, with the key it was for.

const saved = {
  argv: process.argv,
  env: { ...process.env },
  exitCode: process.exitCode,
};
let restoreFetch = () => {};
let stdout = '';
let stderr = '';

beforeEach(() => {
  stdout = '';
  stderr = '';
  vi.spyOn(process.stdout, 'write').mockImplementation((chunk: unknown) => {
    stdout += String(chunk);
    return true;
  });
  vi.spyOn(process.stderr, 'write').mockImplementation((chunk: unknown) => {
    stderr += String(chunk);
    return true;
  });
  process.env = {
    ...saved.env,
    ALVA_API_KEY: 'alva_test_key',
    ALVA_ENDPOINT: 'https://api.test',
    ALVA_PROFILE: 'default',
    XDG_CONFIG_HOME: '/nonexistent/alva-cli-entry-test',
  };
});

afterEach(() => {
  vi.restoreAllMocks();
  restoreFetch();
  process.argv = saved.argv;
  process.env = saved.env;
  process.exitCode = saved.exitCode;
  vi.resetModules();
});

/** Runs `alva <args>` in this process and waits for it to set its exit code. */
async function alva(args: string[]): Promise<void> {
  process.exitCode = undefined;
  process.argv = ['node', '/usr/local/bin/alva', ...args];
  vi.resetModules();
  await import('../../src/cli/index.js');
  await vi.waitFor(() => {
    if (process.exitCode === undefined && stdout === '') {
      throw new Error('still running');
    }
  });
}

describe('alva trading keys orders place (entry point)', () => {
  it('writes a failed placement to stderr as one JSON document naming the key', async () => {
    const f = fakeV2(
      {
        [`POST /me/trading-keys/${KEY}/orders`]: () =>
          problem(409, 'CONFLICT', {
            reason: 'ORDER_REFUSED',
            detail: 'notional above the key funding',
          }),
      },
      { unpublished: true }
    );
    restoreFetch = f.restore;

    await alva([
      'trading',
      'keys',
      'orders',
      'place',
      '--key-id',
      KEY,
      '--account-id',
      TRADING_ACCOUNT,
      '--order',
      JSON.stringify(OKX_SPOT_ORDER),
      '--idempotency-key',
      'decision-7d3e',
    ]);

    expect(process.exitCode).toBe(1);
    expect(stdout).toBe('');
    const output = JSON.parse(stderr) as {
      error: { reason: string; details: { keyId: string }; message: string };
    };
    expect(output.error).toMatchObject({
      reason: 'ORDER_REFUSED',
      details: { keyId: KEY },
    });
    expect(output.error.message).toMatch(/^alxd refused the order/);
    expect(f.calls).toHaveLength(1);
  });

  it('writes a missing --key-id failure on place or cancel as JSON with zero requests', async () => {
    const f = fakeV2({}, { unpublished: true });
    restoreFetch = f.restore;

    for (const [leaf, args] of [
      [
        'place',
        [
          'trading',
          'keys',
          'orders',
          'place',
          '--account-id',
          TRADING_ACCOUNT,
          '--order',
          JSON.stringify(OKX_SPOT_ORDER),
          '--idempotency-key',
          'decision-7d3e',
        ],
      ],
      [
        'cancel',
        [
          'trading',
          'keys',
          'orders',
          'cancel',
          '--order-id',
          'ord_01',
          '--idempotency-key',
          'cancel-7d3e',
        ],
      ],
    ] as const) {
      stdout = '';
      stderr = '';
      await alva([...args]);

      expect(process.exitCode, leaf).toBe(1);
      expect(stdout, leaf).toBe('');
      const output = JSON.parse(stderr) as {
        error: {
          code: string;
          message: string;
          invalidParams?: Array<{ name: string; reason: string }>;
        };
      };
      expect(output.error, leaf).toMatchObject({
        code: 'INVALID_ARGUMENT',
        invalidParams: [{ name: '--key-id', reason: 'required' }],
      });
      expect(output.error.message, leaf).toMatch(
        new RegExp(
          `'trading keys orders ${leaf}' requires --key-id: take keyId from 'alva trading keys describe'`
        )
      );
    }

    expect(f.calls).toHaveLength(0);
  });
});
