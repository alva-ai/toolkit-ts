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
  const f = fakeV2(routes);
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

  it('refuses to place or cancel without an idempotency key, before sending, naming the key', async () => {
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
        details: { keyId: KEY },
      });
    }
    expect(f.calls).toHaveLength(0);
  });

  it('never chooses the key of a placement or cancellation', async () => {
    const f = fake({ 'GET /me/trading-keys': () => page([tradingKey()]) });
    const keys = client().trading.keys;
    const noKey = undefined as unknown as string;

    for (const call of [
      () => keys.placeOrder(noKey, body, { idempotencyKey: 'k-1' }),
      () => keys.placeOrder(' ', body, { idempotencyKey: 'k-1' }),
      () => keys.cancelOrder(noKey, TRADING_ORDER, { idempotencyKey: 'c-1' }),
    ]) {
      await expect(call()).rejects.toMatchObject({
        code: 'INVALID_ARGUMENT',
        invalidParams: [{ name: 'keyId', reason: 'required' }],
        message: expect.stringMatching(
          /needs the keyId of the trading key: take it from describe/
        ),
      });
    }
    expect(f.calls).toHaveLength(0);
  });

  it("names the key in errors from the call's own checks", async () => {
    const f = fake({});

    // "." would name another route: v2Path refuses it inside the boundary.
    await expect(
      client().trading.keys.cancelOrder(KEY, '.', { idempotencyKey: 'c-1' })
    ).rejects.toMatchObject({
      code: 'INVALID_ARGUMENT',
      message: 'invalid path segment "."',
      details: { keyId: KEY },
    });
    const anonymous = new AlvaClient({ baseUrl: 'https://api.test' });
    await expect(
      anonymous.trading.keys.placeOrder(KEY, body, { idempotencyKey: 'k-1' })
    ).rejects.toMatchObject({
      code: 'UNAUTHENTICATED',
      details: { keyId: KEY },
    });
    await expect(anonymous.trading.keys.list()).rejects.toMatchObject({
      code: 'UNAUTHENTICATED',
      details: undefined,
    });
    expect(f.calls).toHaveLength(0);
  });

  it('lists orders with a pageSize, reads one and cancels one', async () => {
    const canceled = tradingOrder({ status: 'CANCELED' });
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

  it('keeps any other error as it is, adding the key it was for', async () => {
    fake({
      'GET /me/trading-keys': () => problem(403, 'PERMISSION_DENIED'),
      [`GET /me/trading-keys/${KEY}`]: () => problem(403, 'PERMISSION_DENIED'),
    });
    const keys = client().trading.keys;

    const listed = await keys.list().catch((e: unknown) => e);
    expect(listed).toMatchObject({ message: 'PERMISSION_DENIED detail' });
    expect((listed as AlvaError).details).toBeUndefined();
    await expect(keys.describe(KEY)).rejects.toMatchObject({
      message: 'PERMISSION_DENIED detail',
      status: 403,
      details: { keyId: KEY },
    });
  });
});

const REFUSALS = [
  ['TRADING_KEY_NOT_FOUND', 404, 'NOT_FOUND'],
  ['TRADING_NOT_ALLOWED', 403, 'PERMISSION_DENIED'],
  ['ORDER_REFUSED', 409, 'CONFLICT'],
  ['IDEMPOTENCY_KEY_REUSED', 422, 'UNPROCESSABLE_CONTENT'],
] as const;
type Reason = (typeof REFUSALS)[number][0];

type Keys = ReturnType<typeof client>['trading']['keys'];
const CALLS: Record<
  | 'list'
  | 'describe'
  | 'preview'
  | 'place'
  | 'orders'
  | 'order'
  | 'cancel'
  | 'stop',
  { route: string; run: (keys: Keys) => Promise<unknown> }
> = {
  list: { route: 'GET /me/trading-keys', run: (k) => k.list() },
  describe: {
    route: `GET /me/trading-keys/${KEY}`,
    run: (k) => k.describe(KEY),
  },
  preview: {
    route: `POST /me/trading-keys/${KEY}/order-previews`,
    run: (k) => k.previewOrder(KEY, body),
  },
  place: {
    route: `POST /me/trading-keys/${KEY}/orders`,
    run: (k) => k.placeOrder(KEY, body, { idempotencyKey: 'k-1' }),
  },
  orders: {
    route: `GET /me/trading-keys/${KEY}/orders`,
    run: (k) => k.orders(KEY),
  },
  order: {
    route: `GET /me/trading-keys/${KEY}/orders/${TRADING_ORDER}`,
    run: (k) => k.order(KEY, TRADING_ORDER),
  },
  cancel: {
    route: `POST /me/trading-keys/${KEY}/orders/${TRADING_ORDER}/cancel`,
    run: (k) => k.cancelOrder(KEY, TRADING_ORDER, { idempotencyKey: 'c-1' }),
  },
  stop: {
    route: `POST /me/trading-keys/${KEY}/accounts/${TRADING_ACCOUNT}/position-stop`,
    run: (k) =>
      k.setPositionStop(KEY, TRADING_ACCOUNT, { pair: 'P', stopPrice: '1' }),
  },
};
type Call = keyof typeof CALLS;

/** The error of `call` when the gateway refuses it with `reason`. */
async function refused(call: Call, reason: Reason): Promise<AlvaError> {
  const [, status, code] = REFUSALS.find(([r]) => r === reason)!;
  fake({
    [CALLS[call].route]: () =>
      problem(status, code, { reason, detail: `${reason} from alxd` }),
  });
  try {
    const error = await CALLS[call]
      .run(client().trading.keys)
      .catch((e: unknown) => e);
    expect(error, `${call} ${reason}`).toBeInstanceOf(AlvaError);
    return error as AlvaError;
  } finally {
    restore();
  }
}

describe('trading-key refusals say what to do for the call that failed', () => {
  it.each(Object.keys(CALLS) as Call[])(
    '%s: keeps reason, status, code and the detail, and names the key',
    async (call) => {
      for (const [reason, status, code] of REFUSALS) {
        const error = await refused(call, reason);
        expect(error, reason).toMatchObject({ reason, status, code });
        expect(error.message, reason).toContain(`${reason} from alxd`);
        expect(error.cause, reason).toBeInstanceOf(AlvaError);
        expect(error.details, reason).toEqual(
          call === 'list' ? undefined : { keyId: KEY }
        );
      }
    }
  );

  it.each(['list', 'describe', 'preview', 'place', 'orders', 'order'] as const)(
    '%s: an unauthorized or disallowed run is told who can trade',
    async (call) => {
      expect((await refused(call, 'TRADING_KEY_NOT_FOUND')).message).toMatch(
        /no such live trading key.*authorize this task in the Alva web app or App/
      );
      expect((await refused(call, 'TRADING_NOT_ALLOWED')).message).toMatch(
        /Only a scheduled task running as its owner, or the user's own conversation .* can trade.*Group chats, run-as tasks/
      );
    }
  );

  it('place: a refused order is fixed and placed with a new key', async () => {
    expect((await refused('place', 'ORDER_REFUSED')).message).toMatch(
      /^alxd refused the order: ORDER_REFUSED from alxd\. Nothing was placed\..*place it with a new idempotency key/
    );
    expect((await refused('place', 'IDEMPOTENCY_KEY_REUSED')).message).toMatch(
      /already used for a different order.*retry that same order unchanged.*new idempotency key/
    );
  });

  it('stop: a refused stop says the position keeps the one it had', async () => {
    expect((await refused('stop', 'ORDER_REFUSED')).message).toMatch(
      /^alxd refused the stop: .*stop is unchanged\. Read the position/
    );
  });

  it('preview: a refused order is fixed and previewed again', async () => {
    const message = (await refused('preview', 'ORDER_REFUSED')).message;
    expect(message).toMatch(
      /^alxd would refuse this order: .*Nothing was placed\./
    );
    expect(message.endsWith('fix the order and preview it again.')).toBe(true);
    expect(message).not.toMatch(/place it with|place only|placing/);
  });

  it('cancel: every refusal says to read the order and never to place a new one', async () => {
    for (const [reason] of REFUSALS) {
      const message = (await refused('cancel', reason)).message;
      expect(message, reason).toContain(
        'Never place a new order to replace a failed cancel'
      );
      expect(message, reason).toContain(
        `alva trading keys orders get --key-id ${KEY} --order-id ${TRADING_ORDER}`
      );
      expect(message, reason).not.toMatch(
        /place it with|for a new or changed order|preview it/
      );
    }
    expect((await refused('cancel', 'ORDER_REFUSED')).message).toMatch(
      /^alxd refused to cancel order trading_order_0a1: ORDER_REFUSED from alxd\./
    );
    expect((await refused('cancel', 'IDEMPOTENCY_KEY_REUSED')).message).toMatch(
      /Cancel with a new idempotency key/
    );
  });

  it.each(['list', 'describe', 'orders', 'order'] as const)(
    '%s: a refused read changed nothing and asks for no order',
    async (call) => {
      for (const reason of [
        'ORDER_REFUSED',
        'IDEMPOTENCY_KEY_REUSED',
      ] as const) {
        const message = (await refused(call, reason)).message;
        expect(message, reason).toMatch(/Nothing was placed/);
        expect(message, reason).not.toMatch(
          /place it with|preview it|for a new or changed order|Cancel with/
        );
      }
      for (const [reason] of REFUSALS) {
        expect((await refused(call, reason)).message, reason).not.toMatch(
          /place it with a new idempotency key|Cancel with/
        );
      }
    }
  );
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
    const three = [
      ...two,
      tradingKey({ id: 'trading_key_0c3', accounts: ['trading_account_0c3'] }),
    ];
    let error: unknown;
    try {
      selectTradingKey(three, TRADING_ACCOUNT);
    } catch (e) {
      error = e;
    }
    expect(error).toMatchObject({ code: 'INVALID_ARGUMENT', status: 400 });
    expect((error as AlvaError).message).toMatch(
      /^2 of this run's trading keys cover account trading_account_0a1.*revoke/
    );
    expect((error as AlvaError).message).not.toContain('trading_key_0c3');
    // Only the keys covering the account: not the third one.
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
