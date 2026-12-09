import { afterEach, describe, expect, it, vi } from 'vitest';
import { AlvaClient } from '../../src/client.js';
import { dispatchCli } from '../../src/cli/dispatch.js';
import { dispatch as dispatchEmbedded } from '../../src/cli/embeddedDispatch.js';
import { AlvaError, CliUsageError } from '../../src/error.js';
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

function client(): AlvaClient {
  return new AlvaClient({ apiKey: 'test-key', baseUrl: 'https://api.test' });
}

let restore = () => {};
afterEach(() => restore());

function fake(routes: Parameters<typeof fakeV2>[0]) {
  const f = fakeV2(routes, { unpublished: true });
  restore = f.restore;
  return f;
}

const ORDER = JSON.stringify(OKX_SPOT_ORDER);
const TWO_KEYS = page([
  tradingKey(),
  tradingKey({ id: OTHER_KEY, accounts: [OTHER_ACCOUNT] }),
]);
const dispatchers = [
  ['terminal', dispatchCli],
  ['embedded', dispatchEmbedded],
] as const;

describe('alva trading keys', () => {
  it.each(dispatchers)(
    '%s: lists the keys and describes the only one',
    async (_, dispatch) => {
      const f = fake({
        'GET /me/trading-keys': () => page([tradingKey()]),
        [`GET /me/trading-keys/${KEY}`]: () => description(),
      });

      await expect(
        dispatch(client(), ['trading', 'keys', 'list'])
      ).resolves.toEqual(page([tradingKey()]));
      await expect(
        dispatch(client(), ['trading', 'keys', 'describe'])
      ).resolves.toEqual(description());
      expect(f.calls.map((c) => `${c.method} ${c.path}`)).toEqual([
        'GET /me/trading-keys',
        'GET /me/trading-keys',
        `GET /me/trading-keys/${KEY}`,
      ]);
    }
  );

  it.each(dispatchers)(
    '%s: previews and places on the key covering --account-id',
    async (_, dispatch) => {
      const f = fake({
        'GET /me/trading-keys': () => TWO_KEYS,
        [`POST /me/trading-keys/${OTHER_KEY}/order-previews`]: () => preview(),
        [`POST /me/trading-keys/${OTHER_KEY}/orders`]: () => tradingOrder(),
      });
      const order = ['--account-id', OTHER_ACCOUNT, '--order', ORDER];

      await expect(
        dispatch(client(), ['trading', 'keys', 'orders', 'preview', ...order])
      ).resolves.toEqual(preview());
      await expect(
        dispatch(client(), [
          'trading',
          'keys',
          'orders',
          'place',
          ...order,
          '--idempotency-key',
          'btc-dca-2026-12-09',
        ])
      ).resolves.toEqual(tradingOrder());
      const posts = f.calls.filter((c) => c.method === 'POST');
      expect(posts.map((c) => c.body)).toEqual([
        { accountId: OTHER_ACCOUNT, order: OKX_SPOT_ORDER },
        { accountId: OTHER_ACCOUNT, order: OKX_SPOT_ORDER },
      ]);
      expect(posts[1].headers['Idempotency-Key']).toBe('"btc-dca-2026-12-09"');
    }
  );

  it('reads --order-file in the terminal; the embedded CLI has no such flag', async () => {
    const f = fake({
      [`POST /me/trading-keys/${KEY}/orders`]: () => tradingOrder(),
    });
    const readText = vi.fn(() => ORDER);
    const place = [
      'trading',
      'keys',
      'orders',
      'place',
      '--key-id',
      KEY,
      '--account-id',
      TRADING_ACCOUNT,
      '--idempotency-key',
      'k-1',
    ];

    await expect(
      dispatchCli(
        client(),
        [...place, '--order-file', 'order.json'],
        undefined,
        {
          localFiles: { readText, readBytes: vi.fn() },
        }
      )
    ).resolves.toEqual(tradingOrder());
    expect(readText).toHaveBeenCalledWith('order.json');
    expect(f.calls[0].body).toEqual({
      accountId: TRADING_ACCOUNT,
      order: OKX_SPOT_ORDER,
    });
    await expect(
      dispatchEmbedded(client(), [...place, '--order-file', 'order.json'])
    ).rejects.toThrow(/--order-file is not supported/);
  });

  it('refuses bad flags before any request', async () => {
    const f = fake({});
    const place = [
      'trading',
      'keys',
      'orders',
      'place',
      '--account-id',
      TRADING_ACCOUNT,
    ];
    const refused: [string[], RegExp][] = [
      [[...place, '--order', ORDER], /--idempotency-key is required/],
      [
        [...place, '--idempotency-key', 'k'],
        /exactly one of --order or --order-file/,
      ],
      [
        [
          ...place,
          '--order',
          ORDER,
          '--order-file',
          'x',
          '--idempotency-key',
          'k',
        ],
        /exactly one of --order or --order-file/,
      ],
      [
        [...place, '--order', '{"okxSpot":', '--idempotency-key', 'k'],
        /--order must be valid JSON/,
      ],
      [
        [
          ...place,
          '--order',
          '{"okxSpot":{},"okxPerp":{}}',
          '--idempotency-key',
          'k',
        ],
        /one typed order.*typedOrderField/,
      ],
      [
        [...place, '--order', '{"pair":"X"}', '--idempotency-key', 'k'],
        /one typed order/,
      ],
      [
        [
          ...place,
          '--order',
          '{"okxSpot":{"baseQty":12345678901234567890}}',
          '--idempotency-key',
          'k',
        ],
        /the order contains a number outside JavaScript's safe range/,
      ],
      [
        ['trading', 'keys', 'orders', 'preview', '--order', ORDER],
        /--account-id is required/,
      ],
      [
        ['trading', 'keys', 'describe', '--key-id', ' '],
        /--key-id is required/,
      ],
      [
        ['trading', 'keys', 'orders', 'list', '--limit', '501'],
        /--limit must be an integer between 1 and 500/,
      ],
      [
        ['trading', 'keys', 'orders', 'cancel', '--idempotency-key', 'k'],
        /--order-id is required/,
      ],
    ];
    for (const [argv, message] of refused) {
      const error = await dispatchCli(client(), argv).catch((e: unknown) => e);
      expect(error, argv.join(' ')).toBeInstanceOf(CliUsageError);
      expect((error as Error).message, argv.join(' ')).toMatch(message);
    }
    await expect(
      dispatchCli(client(), [
        ...place,
        '--order',
        ORDER,
        '--idempotency-key',
        'has space',
      ])
    ).rejects.toMatchObject({ reason: 'IDEMPOTENCY_KEY_INVALID' });
    expect(f.calls).toHaveLength(0);
  });

  it('lists the candidate keys when it cannot choose one', async () => {
    const f = fake({ 'GET /me/trading-keys': () => TWO_KEYS });

    const error = await dispatchCli(client(), [
      'trading',
      'keys',
      'orders',
      'list',
    ]).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(AlvaError);
    expect(error).toMatchObject({ code: 'INVALID_ARGUMENT' });
    expect((error as AlvaError).message).toContain(
      `${KEY} (accounts ${TRADING_ACCOUNT}; expires 2026-12-31T00:00:00Z)`
    );
    expect((error as AlvaError).details).toEqual({
      candidates: [
        {
          id: KEY,
          accounts: [TRADING_ACCOUNT],
          expiresAt: '2026-12-31T00:00:00Z',
        },
        {
          id: OTHER_KEY,
          accounts: [OTHER_ACCOUNT],
          expiresAt: '2026-12-31T00:00:00Z',
        },
      ],
    });
    expect(f.calls).toHaveLength(1);
  });

  it('reads, lists and cancels orders of a named key without listing keys', async () => {
    const f = fake({
      [`GET /me/trading-keys/${KEY}/orders`]: () => page([tradingOrder()]),
      [`GET /me/trading-keys/${KEY}/orders/${TRADING_ORDER}`]: () =>
        tradingOrder(),
      [`POST /me/trading-keys/${KEY}/orders/${TRADING_ORDER}/cancel`]: () =>
        tradingOrder({ status: 'CANCELED' }),
    });
    const orders = ['trading', 'keys', 'orders'];

    await dispatchCli(client(), [
      ...orders,
      'list',
      '--key-id',
      KEY,
      '--limit',
      '20',
    ]);
    await dispatchEmbedded(client(), [
      ...orders,
      'get',
      '--key-id',
      KEY,
      '--order-id',
      TRADING_ORDER,
    ]);
    await expect(
      dispatchCli(client(), [
        ...orders,
        'cancel',
        '--key-id',
        KEY,
        '--order-id',
        TRADING_ORDER,
        '--idempotency-key',
        'cancel-1',
      ])
    ).resolves.toMatchObject({ status: 'CANCELED' });
    expect(f.calls.map((c) => `${c.method} ${c.path}?${c.query}`)).toEqual([
      `GET /me/trading-keys/${KEY}/orders?pageSize=20`,
      `GET /me/trading-keys/${KEY}/orders/${TRADING_ORDER}?`,
      `POST /me/trading-keys/${KEY}/orders/${TRADING_ORDER}/cancel?`,
    ]);
    expect(f.calls[2].headers['Idempotency-Key']).toBe('"cancel-1"');
  });

  it.each(dispatchers)(
    '%s: shows an order status it does not know as it is',
    async (_, dispatch) => {
      const halted = tradingOrder({ status: 'HALTED_BY_VENUE' });
      fake({
        [`GET /me/trading-keys/${KEY}/orders/${TRADING_ORDER}`]: () => halted,
        [`GET /me/trading-keys/${KEY}/orders`]: () => page([halted]),
      });
      const orders = ['trading', 'keys', 'orders'];

      await expect(
        dispatch(client(), [
          ...orders,
          'get',
          '--key-id',
          KEY,
          '--order-id',
          TRADING_ORDER,
        ])
      ).resolves.toEqual(halted);
      await expect(
        dispatch(client(), [...orders, 'list', '--key-id', KEY])
      ).resolves.toEqual(page([halted]));
    }
  );

  it('says a run that may not trade cannot, and a run without a key to ask for one', async () => {
    fake({
      'GET /me/trading-keys': [
        () =>
          problem(403, 'PERMISSION_DENIED', {
            reason: 'TRADING_NOT_ALLOWED',
            detail: 'the run is not a scheduled task running as its owner',
          }),
        () => page([]),
      ],
    });

    await expect(
      dispatchCli(client(), ['trading', 'keys', 'list'])
    ).rejects.toMatchObject({
      reason: 'TRADING_NOT_ALLOWED',
      message: expect.stringMatching(
        /Only a scheduled task running as its owner can trade.*not a scheduled task running as its owner/
      ),
    });
    await expect(
      dispatchEmbedded(client(), ['trading', 'keys', 'describe'])
    ).rejects.toMatchObject({
      reason: 'TRADING_KEY_NOT_FOUND',
      message: expect.stringMatching(/authorize this task in the Alva web app/),
    });
  });

  it('says a reused idempotency key needs a new key for a new order', async () => {
    fake({
      [`POST /me/trading-keys/${KEY}/orders`]: () =>
        problem(409, 'CONFLICT', {
          reason: 'IDEMPOTENCY_KEY_REUSED',
          detail: 'idempotency_key k-1 was used for a different order',
        }),
    });

    await expect(
      dispatchEmbedded(client(), [
        'trading',
        'keys',
        'orders',
        'place',
        '--key-id',
        KEY,
        '--account-id',
        TRADING_ACCOUNT,
        '--order',
        ORDER,
        '--idempotency-key',
        'k-1',
      ])
    ).rejects.toMatchObject({
      status: 409,
      reason: 'IDEMPOTENCY_KEY_REUSED',
      message: expect.stringMatching(
        /k-1 was used for a different order.*use a new idempotency key/
      ),
    });
  });

  it('explains keys and idempotency keys in the help of both CLIs', async () => {
    const terminal = (await dispatchCli(client(), ['trading', '--help'])) as {
      text: string;
    };
    expect(terminal.text).toContain('keys orders place');
    expect(terminal.text).toMatch(
      /Reuse the same key\s+when retrying the same intended order/
    );
    expect(terminal.text).toMatch(/Use a\s+new key for every new order/);
    await expect(
      dispatchCli(client(), ['trading', 'keys', 'orders'])
    ).resolves.toEqual({ _help: true, text: terminal.text });

    const tree = (await dispatchEmbedded(client(), ['trading', 'keys'])) as {
      text: string;
    };
    expect(tree.text).toMatch(/list -> describe -> orders preview/);
    expect(tree.text).toMatch(/Copy describe's spellings\s+exactly/);
    expect(tree.text).toContain('SIDE_BUY');
    expect(terminal.text).toContain('"side":"SIDE_BUY"');
    expect(terminal.text).not.toMatch(/"(buy|sell|limit|market)"/);
    const place = (await dispatchEmbedded(client(), [
      'trading',
      'keys',
      'orders',
      'place',
      '--help',
    ])) as { text: string };
    expect(place.text).toMatch(/Reuse it when retrying the same intended/);
    expect(place.text).toMatch(/Use a new key for every new\s+order/);
  });
});
