import { afterEach, describe, expect, it, vi } from 'vitest';
import { AlvaClient } from '../../src/client.js';
import { AlvaError } from '../../src/error.js';
import { selectTradingKey } from '../../src/resources/tradingKeys.js';
import { fakeV2, problem } from '../fakeV2.js';
import { page } from '../marketV2.js';
import {
  description,
  KEY,
  OKX_SPOT_ORDER,
  OTHER_ACCOUNT,
  OTHER_KEY,
  preview,
  TRADING_ACCOUNT,
  TRADING_ORDER,
  tradingKey,
  tradingOrder,
} from '../tradingKeysV2.js';

let restore = () => {};
afterEach(() => restore());

function client() {
  return new AlvaClient({ apiKey: 'key', baseUrl: 'https://api.test' });
}

function fake(routes: Parameters<typeof fakeV2>[0]) {
  const f = fakeV2(routes, { unpublished: true });
  restore = f.restore;
  return f;
}

const body = { accountId: TRADING_ACCOUNT, order: OKX_SPOT_ORDER };

describe('TradingKeysResource (client.trading.keys)', () => {
  it('lists the keys and describes one by its Node ID', async () => {
    const f = fake({
      'GET /me/trading-keys': () => page([tradingKey()]),
      [`GET /me/trading-keys/${KEY}`]: () => description(),
    });
    const keys = client().trading.keys;

    await expect(keys.list()).resolves.toEqual(page([tradingKey()]));
    await expect(keys.describe(KEY)).resolves.toEqual(description());
    expect(f.calls.map((c) => `${c.method} ${c.path}?${c.query}`)).toEqual([
      'GET /me/trading-keys?',
      `GET /me/trading-keys/${KEY}?`,
    ]);
  });

  it('previews and places an order with its account and typed order', async () => {
    const f = fake({
      [`POST /me/trading-keys/${KEY}/order-previews`]: () => preview(),
      [`POST /me/trading-keys/${KEY}/orders`]: () => tradingOrder(),
    });
    const keys = client().trading.keys;

    await expect(keys.previewOrder(KEY, body)).resolves.toEqual(preview());
    await expect(
      keys.placeOrder(KEY, body, { idempotencyKey: 'btc-dca-2026-12-09' })
    ).resolves.toEqual(tradingOrder());
    expect(f.calls.map((c) => c.body)).toEqual([body, body]);
    expect(f.calls[1].headers['Idempotency-Key']).toBe('"btc-dca-2026-12-09"');
  });

  it('retries an unclear placement with the same idempotency key', async () => {
    const f = fake({
      [`POST /me/trading-keys/${KEY}/orders`]: [
        () => problem(504, 'DEADLINE_EXCEEDED'),
        () => tradingOrder(),
      ],
    });
    vi.useFakeTimers();
    try {
      const pending = client().trading.keys.placeOrder(KEY, body, {
        idempotencyKey: 'k-1',
      });
      await vi.runAllTimersAsync();
      await expect(pending).resolves.toEqual(tradingOrder());
    } finally {
      vi.useRealTimers();
    }
    expect(f.calls.map((c) => c.headers['Idempotency-Key'])).toEqual([
      '"k-1"',
      '"k-1"',
    ]);
  });

  it('refuses to place or cancel without an idempotency key, before sending', async () => {
    const f = fake({});
    const keys = client().trading.keys;

    for (const call of [
      () =>
        keys.placeOrder(KEY, body, {} as unknown as { idempotencyKey: string }),
      () => keys.cancelOrder(KEY, TRADING_ORDER, { idempotencyKey: '' }),
    ]) {
      await expect(call()).rejects.toMatchObject({
        code: 'INVALID_ARGUMENT',
        reason: 'IDEMPOTENCY_KEY_REQUIRED',
      });
    }
    expect(f.calls).toHaveLength(0);
  });

  it('lists orders with a pageSize, reads one and cancels one', async () => {
    const canceled = tradingOrder({ status: 'canceled' });
    const f = fake({
      [`GET /me/trading-keys/${KEY}/orders`]: () => page([tradingOrder()]),
      [`GET /me/trading-keys/${KEY}/orders/${TRADING_ORDER}`]: () =>
        tradingOrder(),
      [`POST /me/trading-keys/${KEY}/orders/${TRADING_ORDER}/cancel`]: () =>
        canceled,
    });
    const keys = client().trading.keys;

    await expect(keys.orders(KEY, { pageSize: 20 })).resolves.toEqual(
      page([tradingOrder()])
    );
    await expect(keys.order(KEY, TRADING_ORDER)).resolves.toEqual(
      tradingOrder()
    );
    await expect(
      keys.cancelOrder(KEY, TRADING_ORDER, { idempotencyKey: 'cancel-1' })
    ).resolves.toEqual(canceled);
    expect(f.calls[0].query.toString()).toBe('pageSize=20');
    expect(f.calls[2].body).toBeUndefined();
    expect(f.calls[2].headers['Idempotency-Key']).toBe('"cancel-1"');
  });

  it('says what each refusal reason means and keeps the detail', async () => {
    const cases = [
      ['TRADING_KEY_NOT_FOUND', 404, 'NOT_FOUND', /authorize this task/],
      [
        'TRADING_NOT_ALLOWED',
        403,
        'PERMISSION_DENIED',
        /running as its owner.*run-as/,
      ],
      ['ORDER_REFUSED', 409, 'CONFLICT', /^alxd refused the order/],
      [
        'IDEMPOTENCY_KEY_REUSED',
        409,
        'CONFLICT',
        /already used for a different order.*retry that same order unchanged.*new idempotency key/,
      ],
    ] as const;
    for (const [reason, status, code, meaning] of cases) {
      fake({
        [`GET /me/trading-keys/${KEY}`]: () =>
          problem(status, code, { reason, detail: `${reason} from alxd` }),
      });
      const error = await client()
        .trading.keys.describe(KEY)
        .catch((e: unknown) => e);
      expect(error).toBeInstanceOf(AlvaError);
      expect(error).toMatchObject({ reason, status, code });
      expect((error as AlvaError).message).toMatch(meaning);
      expect((error as AlvaError).message).toContain(`${reason} from alxd`);
      expect((error as AlvaError).cause).toBeInstanceOf(AlvaError);
      restore();
    }

    fake({
      [`GET /me/trading-keys/${KEY}`]: () => problem(403, 'PERMISSION_DENIED'),
    });
    await expect(client().trading.keys.describe(KEY)).rejects.toMatchObject({
      message: 'PERMISSION_DENIED detail',
    });
  });
});

describe('trading key selection', () => {
  const two = [
    tradingKey(),
    tradingKey({ id: OTHER_KEY, accounts: [TRADING_ACCOUNT, OTHER_ACCOUNT] }),
  ];

  it('uses a named key as is, without a request', async () => {
    const f = fake({});
    await expect(
      client().trading.keys.select({ keyId: OTHER_KEY })
    ).resolves.toBe(OTHER_KEY);
    expect(f.calls).toHaveLength(0);
  });

  it("uses the run's only key, and reads every page of keys", async () => {
    fake({
      'GET /me/trading-keys': [
        () => page([], 'p2'),
        () => page([tradingKey()]),
      ],
    });
    await expect(
      client().trading.keys.select({ accountId: OTHER_ACCOUNT })
    ).resolves.toBe(KEY);
  });

  it('picks among several keys the only one covering the account', () => {
    expect(selectTradingKey(two, OTHER_ACCOUNT).id).toBe(OTHER_KEY);
  });

  it('refuses several keys without an account, listing the candidates', () => {
    let error: unknown;
    try {
      selectTradingKey(two);
    } catch (e) {
      error = e;
    }
    expect(error).toMatchObject({ code: 'INVALID_ARGUMENT', status: 400 });
    expect((error as AlvaError).message).toMatch(/2 trading keys.*--key-id/);
    expect((error as AlvaError).details).toEqual({
      candidates: [
        {
          id: KEY,
          accounts: [TRADING_ACCOUNT],
          expiresAt: '2026-12-31T00:00:00Z',
        },
        {
          id: OTHER_KEY,
          accounts: [TRADING_ACCOUNT, OTHER_ACCOUNT],
          expiresAt: '2026-12-31T00:00:00Z',
        },
      ],
    });
  });

  it('refuses several keys of one account, and an account no key covers', () => {
    expect(() => selectTradingKey(two, TRADING_ACCOUNT)).toThrow(
      /2 of this run's trading keys cover account trading_account_0a1.*revoke/
    );
    expect(() => selectTradingKey(two, 'trading_account_0zz')).toThrow(
      expect.objectContaining({
        code: 'NOT_FOUND',
        message: expect.stringMatching(/None of this run's 2 trading keys/),
      })
    );
  });

  it('refuses a run without keys as TRADING_KEY_NOT_FOUND', () => {
    expect(() => selectTradingKey([])).toThrow(
      expect.objectContaining({
        code: 'NOT_FOUND',
        reason: 'TRADING_KEY_NOT_FOUND',
        message: expect.stringMatching(/authorize this task.*Alva web app/),
      })
    );
  });
});
