import { afterEach, describe, expect, it, vi } from 'vitest';
import { AlvaClient } from '../../src/client.js';
import { dispatchCli } from '../../src/cli/dispatch.js';
import { dispatch as dispatchEmbedded } from '../../src/cli/embeddedDispatch.js';
import { AlvaError, alvaErrorOutput, CliUsageError } from '../../src/error.js';
import { tradingKeyRestId } from '../../src/resources/tradingKeys.js';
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
  const f = fakeV2(routes);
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
    '%s: previews on the key covering --account-id and says which key; places only on a named key',
    async (_, dispatch) => {
      const placed = tradingOrder({ keyId: OTHER_KEY });
      const f = fake({
        'GET /me/trading-keys': () => TWO_KEYS,
        [`POST /me/trading-keys/${OTHER_KEY}/order-previews`]: () => preview(),
        [`POST /me/trading-keys/${OTHER_KEY}/orders`]: () => placed,
      });
      const stderr = { write: vi.fn() };
      const order = ['--account-id', OTHER_ACCOUNT, '--order', ORDER];

      await expect(
        dispatch(
          client(),
          ['trading', 'keys', 'orders', 'preview', ...order],
          undefined,
          { stderr }
        )
      ).resolves.toEqual({ keyId: OTHER_KEY, ...preview() });
      await expect(
        dispatch(
          client(),
          [
            'trading',
            'keys',
            'orders',
            'place',
            '--key-id',
            OTHER_KEY,
            ...order,
            '--idempotency-key',
            'decision-7d3e',
          ],
          undefined,
          { stderr }
        )
      ).resolves.toEqual({ ...placed, keyId: OTHER_KEY });
      const posts = f.calls.filter((c) => c.method === 'POST');
      expect(posts.map((c) => c.body)).toEqual([
        { accountId: OTHER_ACCOUNT, order: OKX_SPOT_ORDER },
        { accountId: OTHER_ACCOUNT, order: OKX_SPOT_ORDER },
      ]);
      expect(posts[1].headers['Idempotency-Key']).toBe('"decision-7d3e"');
      // Only preview listed the keys; nothing is written to stderr.
      expect(f.calls.filter((c) => c.method === 'GET')).toHaveLength(1);
      expect(stderr.write).not.toHaveBeenCalled();
    }
  );

  it.each(dispatchers)(
    '%s: --leverage goes with the order, and only 1 to 3',
    async (_, dispatch) => {
      const f = fake({
        [`POST /me/trading-keys/${KEY}/order-previews`]: () => preview(),
        [`POST /me/trading-keys/${KEY}/orders`]: () => tradingOrder(),
      });
      const run = (leaf: string, leverage: string, ...more: string[]) =>
        dispatch(client(), [
          'trading',
          'keys',
          'orders',
          leaf,
          '--key-id',
          KEY,
          '--account-id',
          TRADING_ACCOUNT,
          '--order',
          ORDER,
          '--leverage',
          leverage,
          ...more,
        ]);

      await run('preview', '3');
      await run('place', '2', '--idempotency-key', 'k-1');
      const body = { accountId: TRADING_ACCOUNT, order: OKX_SPOT_ORDER };
      expect(f.calls.map((c) => c.body)).toEqual([
        { ...body, leverage: 3 },
        { ...body, leverage: 2 },
      ]);
      for (const bad of ['0', '4', '1.5', 'max']) {
        await expect(run('preview', bad)).rejects.toThrow(
          /--leverage must be an integer between 1 and 3/
        );
      }
      expect(f.calls).toHaveLength(2);
    }
  );

  it.each(dispatchers)(
    '%s: --open-short goes with the order, and is left out otherwise',
    async (_, dispatch) => {
      const f = fake({
        [`POST /me/trading-keys/${KEY}/order-previews`]: () => preview(),
        [`POST /me/trading-keys/${KEY}/orders`]: () => tradingOrder(),
      });
      const run = (leaf: string, ...more: string[]) =>
        dispatch(client(), [
          'trading',
          'keys',
          'orders',
          leaf,
          '--key-id',
          KEY,
          '--account-id',
          TRADING_ACCOUNT,
          '--order',
          ORDER,
          ...more,
        ]);

      await run('preview', '--open-short');
      await run(
        'place',
        '--open-short',
        '--leverage',
        '2',
        '--idempotency-key',
        'k-1'
      );
      await run('preview');
      const body = { accountId: TRADING_ACCOUNT, order: OKX_SPOT_ORDER };
      expect(f.calls.map((c) => c.body)).toEqual([
        { ...body, openShort: true },
        { ...body, openShort: true, leverage: 2 },
        body,
      ]);
    }
  );

  it.each(dispatchers)(
    '%s: sets and removes the stop of a position on a named key',
    async (_, dispatch) => {
      const position = { pair: 'HYPERLIQUID_PERP_BTC_USDC', stop: null };
      const f = fake({
        [`POST /me/trading-keys/${KEY}/accounts/${TRADING_ACCOUNT}/position-stop`]:
          () => position,
      });
      const run = (leaf: string, ...flags: string[]) =>
        dispatch(client(), ['trading', 'keys', 'stops', leaf, ...flags]);
      const on = ['--account-id', TRADING_ACCOUNT, '--pair', position.pair];

      await expect(
        run('set', '--key-id', KEY, ...on, '--stop-price', '47000')
      ).resolves.toEqual({ ...position, keyId: KEY });
      await run('remove', '--key-id', KEY, ...on);
      expect(f.calls.map((c) => c.body)).toEqual([
        { pair: position.pair, stopPrice: '47000' },
        { pair: position.pair, remove: true },
      ]);

      // A missing price never reads as a removal, nor a missing key as any key.
      await expect(run('set', '--key-id', KEY, ...on)).rejects.toThrow(
        /--stop-price is required/
      );
      const missing = await run('remove', ...on).catch((e: unknown) => e);
      expect(String(missing)).toMatch(
        /'trading keys stops remove' requires --key-id.*read describe before changing the stop again/
      );
      expect(String(missing)).not.toContain('--idempotency-key');
      expect(f.calls).toHaveLength(2);
    }
  );

  it.each(dispatchers)(
    '%s: place and cancel without --key-id are refused before any request',
    async (_, dispatch) => {
      const f = fake({ 'GET /me/trading-keys': () => page([tradingKey()]) });
      const stderr = { write: vi.fn() };
      const commands = [
        [
          'place',
          '--account-id',
          TRADING_ACCOUNT,
          '--order',
          ORDER,
          '--idempotency-key',
          'decision-7d3e',
        ],
        ['cancel', '--order-id', TRADING_ORDER, '--idempotency-key', 'c-1'],
      ];

      for (const [leaf, ...flags] of commands) {
        const error = await dispatch(
          client(),
          ['trading', 'keys', 'orders', leaf!, ...flags],
          undefined,
          { stderr }
        ).catch((e: unknown) => e);
        // An AlvaError, so the terminal writes it as JSON like any other.
        expect(error, leaf).toBeInstanceOf(AlvaError);
        expect(error, leaf).toMatchObject({
          code: 'INVALID_ARGUMENT',
          status: 400,
          invalidParams: [{ name: '--key-id', reason: 'required' }],
        });
        expect((error as Error).message, leaf).toMatch(
          new RegExp(
            `'trading keys orders ${leaf}' requires --key-id: take keyId from 'alva trading keys describe' \\(key\\.id\\), save it with the --idempotency-key`
          )
        );
      }
      expect(f.calls).toHaveLength(0);
      expect(stderr.write).not.toHaveBeenCalled();
    }
  );

  it.each(dispatchers)(
    '%s: an error after the key is chosen names it',
    async (_, dispatch) => {
      fake({
        'GET /me/trading-keys': () => TWO_KEYS,
        [`POST /me/trading-keys/${OTHER_KEY}/order-previews`]: () =>
          problem(409, 'CONFLICT', {
            reason: 'ORDER_REFUSED',
            detail: 'notional above the key funding',
          }),
        [`POST /me/trading-keys/${KEY}/orders/${TRADING_ORDER}/cancel`]: () =>
          problem(500, 'INTERNAL'),
      });

      const refused = await dispatch(client(), [
        'trading',
        'keys',
        'orders',
        'preview',
        '--account-id',
        OTHER_ACCOUNT,
        '--order',
        ORDER,
      ]).catch((e: unknown) => e);
      expect(refused).toMatchObject({
        reason: 'ORDER_REFUSED',
        details: { keyId: OTHER_KEY },
      });
      expect(alvaErrorOutput(refused as AlvaError).error).toMatchObject({
        details: { keyId: OTHER_KEY },
      });
      await expect(
        dispatch(client(), [
          'trading',
          'keys',
          'orders',
          'cancel',
          '--key-id',
          KEY,
          '--order-id',
          TRADING_ORDER,
          '--idempotency-key',
          'c-1',
        ])
      ).rejects.toMatchObject({ code: 'INTERNAL', details: { keyId: KEY } });
    }
  );

  it.each(dispatchers)(
    '%s: a retry with the keyId saved from describe goes to the same key after the run has another',
    async (_, dispatch) => {
      const f = fake({
        // describe sees KEY; by the retry, the user has replaced it.
        'GET /me/trading-keys': [
          () => page([tradingKey()]),
          () => page([tradingKey({ id: OTHER_KEY })]),
        ],
        [`GET /me/trading-keys/${KEY}`]: () => description(),
        [`POST /me/trading-keys/${KEY}/orders`]: [
          () => problem(500, 'INTERNAL'),
          () => tradingOrder(),
        ],
      });

      const described = (await dispatch(client(), [
        'trading',
        'keys',
        'describe',
      ])) as { key: { id: string } };
      const keyId = described.key.id;
      const place = [
        'trading',
        'keys',
        'orders',
        'place',
        '--key-id',
        keyId,
        '--account-id',
        TRADING_ACCOUNT,
        '--order',
        ORDER,
        '--idempotency-key',
        'decision-7d3e',
      ];
      const lost = await dispatch(client(), place).catch((e: unknown) => e);
      expect(lost).toMatchObject({ code: 'INTERNAL', details: { keyId: KEY } });
      await expect(dispatch(client(), place)).resolves.toMatchObject({
        keyId: KEY,
      });

      const posts = f.calls.filter((c) => c.method === 'POST');
      expect(posts.map((c) => c.path)).toEqual([
        `/me/trading-keys/${KEY}/orders`,
        `/me/trading-keys/${KEY}/orders`,
      ]);
      expect(posts.map((c) => c.headers['Idempotency-Key'])).toEqual([
        '"decision-7d3e"',
        '"decision-7d3e"',
      ]);
      expect(posts[1].body).toEqual(posts[0].body);
      // Only describe listed the keys: place never does.
      expect(f.calls.filter((c) => c.path === '/me/trading-keys')).toHaveLength(
        1
      );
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

  it('refuses an order naming a member twice, inline or from a file, before any request', async () => {
    const f = fake({});
    const duplicate =
      '{"okxSpot":{"pair":"OKX_SPOT_BTC_USDT","baseQty":"0.001","baseQty":"1"}}';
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
          localFiles: { readText: vi.fn(() => duplicate), readBytes: vi.fn() },
        }
      )
    ).rejects.toThrow(
      /--order-file for 'trading keys orders place' names 'okxSpot\.baseQty' more than once/
    );
    for (const dispatch of [dispatchCli, dispatchEmbedded]) {
      await expect(
        dispatch(client(), [...place, '--order', duplicate])
      ).rejects.toBeInstanceOf(CliUsageError);
    }
    expect(f.calls).toHaveLength(0);
  });

  it('sends an order whose objects reuse a name in different places', async () => {
    const nested =
      '{"okxSpot":{"pair":"A{\\"b,\\"pair\\":","stop":{"price":"1"},"take":{"price":"2"}}}';
    const f = fake({
      [`POST /me/trading-keys/${KEY}/order-previews`]: () => preview(),
    });

    await dispatchCli(client(), [
      'trading',
      'keys',
      'orders',
      'preview',
      '--key-id',
      KEY,
      '--account-id',
      TRADING_ACCOUNT,
      '--order',
      nested,
    ]);
    expect(f.calls[0].body).toEqual({
      accountId: TRADING_ACCOUNT,
      order: JSON.parse(nested),
    });
  });

  it('refuses bad flags before any request', async () => {
    const f = fake({});
    const place = [
      'trading',
      'keys',
      'orders',
      'place',
      '--key-id',
      KEY,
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
          '{"okxSpot":{"baseQty":"0.001","baseQty":"1"}}',
          '--idempotency-key',
          'k',
        ],
        /--order for 'trading keys orders place' names 'okxSpot\.baseQty' more than once/,
      ],
      [
        [
          ...place,
          '--order',
          '{"okxSpot":{"pair":"X"},"okxSpot":{"pair":"Y"}}',
          '--idempotency-key',
          'k',
        ],
        /names 'okxSpot' more than once/,
      ],
      [
        [
          ...place,
          '--order',
          '{"okxSpot":{"legs":[{"price":"1"},{"price":"2","price":"3"}]}}',
          '--idempotency-key',
          'k',
        ],
        /names 'okxSpot\.legs\[1\]\.price' more than once/,
      ],
      [
        [
          ...place,
          '--order',
          '{"okxSpot":{"baseQty":"0.001","\\u0062aseQty":"1"}}',
          '--idempotency-key',
          'k',
        ],
        /names 'okxSpot\.baseQty' more than once/,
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
        [
          'trading',
          'keys',
          'orders',
          'cancel',
          '--key-id',
          KEY,
          '--idempotency-key',
          'k',
        ],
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
    ).resolves.toMatchObject({ keyId: KEY, status: 'CANCELED' });
    expect(f.calls.map((c) => `${c.method} ${c.path}?${c.query}`)).toEqual([
      `GET /me/trading-keys/${KEY}/orders?pageSize=20`,
      `GET /me/trading-keys/${KEY}/orders/${TRADING_ORDER}?`,
      `POST /me/trading-keys/${KEY}/orders/${TRADING_ORDER}/cancel?`,
    ]);
    expect(f.calls[2].headers['Idempotency-Key']).toBe('"cancel-1"');
  });

  it.each(dispatchers)(
    '%s: shows UNKNOWN, a status the API does not know yet, as it is',
    async (_, dispatch) => {
      const halted = tradingOrder({ status: 'UNKNOWN' });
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
        /Only a scheduled task running as its owner, or the user's own conversation .* can trade; this run cannot \(the run is not a scheduled task running as its owner\)/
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
        problem(422, 'UNPROCESSABLE_CONTENT', {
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
      status: 422,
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
    expect(place.text).toMatch(
      /Reuse\s+it only when retrying that exact order/
    );
    expect(place.text).toMatch(/Use a new key for\s+every new order/);
    expect(place.text).toMatch(/decision ID you generate/);
    expect(place.text).toMatch(
      /--key-id <id>\s+Required\. The key\.id 'trading keys describe'/
    );
    expect(place.text).toMatch(/Pass the same one on every retry/);
    expect(tree.text).toMatch(
      /place and cancel require --key-id\s+<keyId>; pass the same keyId and idempotency key on every retry/
    );
    expect(terminal.text).toMatch(
      /Required by place and cancel: take\s+keyId from 'keys describe' \(key\.id\)/
    );
    for (const text of [terminal.text, tree.text]) {
      // Only place is told to place again; preview and cancel never are.
      const flat = text.replace(/\s+/g, ' ');
      expect(flat).toMatch(
        /ORDER_REFUSED by command: place, fix the order from describe and place it with a new (--)?idempotency[ -]key; preview, fix the order and preview again \(do not place\); cancel, read the order \(orders get\) and never place a new order/
      );
      expect(flat).not.toMatch(/warns on stderr|warning on stderr/);
    }
    for (const text of [terminal.text, tree.text, place.text]) {
      expect(text).not.toMatch(
        /derive it from the decision|task, date, pair, side\)/i
      );
    }
  });
});

describe('alva trading keys describe', () => {
  it.each(dispatchers)(
    '%s: shows the holdings the key manages when the API returns them',
    async (_, dispatch) => {
      const holdings = [
        {
          accountId: TRADING_ACCOUNT,
          pair: 'OKX_SPOT_BTC_USDT',
          quantity: '0.5',
        },
      ];
      const withHoldings = {
        ...description(),
        key: { ...tradingKey(), holdings },
      };
      fake({ [`GET /me/trading-keys/${KEY}`]: () => withHoldings });

      await expect(
        dispatch(client(), ['trading', 'keys', 'describe', '--key-id', KEY])
      ).resolves.toEqual(withHoldings);
    }
  );
});

describe("a RequestTradingKey card's tk_ key id", () => {
  // nodeid.Encode("TradingKey", ALXD_KEY) in alva-gateway pkg/v2/nodeid (Go).
  const ALXD_KEY = 'tk_aaaqeayeaudaocajbifqydiob4';
  const REST_KEY =
    'trading_key_004eq8ttzc5gp2wb5c5wparbnchgpyrv1d9h6jskhf5j6jvv26g';

  it('is the REST ID the gateway encodes; any other ID is kept as is', () => {
    expect(tradingKeyRestId(ALXD_KEY)).toBe(REST_KEY);
    expect(tradingKeyRestId(REST_KEY)).toBe(REST_KEY);
    expect(tradingKeyRestId(KEY)).toBe(KEY);
  });

  it.each(dispatchers)(
    '%s: describe and place send it as the REST ID and print that ID',
    async (_, dispatch) => {
      const placed = tradingOrder({ keyId: REST_KEY });
      const f = fake({
        [`GET /me/trading-keys/${REST_KEY}`]: () => description(),
        [`POST /me/trading-keys/${REST_KEY}/orders`]: () => placed,
      });

      await expect(
        dispatch(client(), [
          'trading',
          'keys',
          'describe',
          '--key-id',
          ALXD_KEY,
        ])
      ).resolves.toEqual(description());
      await expect(
        dispatch(client(), [
          'trading',
          'keys',
          'orders',
          'place',
          '--key-id',
          ALXD_KEY,
          '--account-id',
          TRADING_ACCOUNT,
          '--order',
          ORDER,
          '--idempotency-key',
          'decision-1',
        ])
      ).resolves.toEqual({ ...placed, keyId: REST_KEY });
      expect(f.calls.map((c) => `${c.method} ${c.path}`)).toEqual([
        `GET /me/trading-keys/${REST_KEY}`,
        `POST /me/trading-keys/${REST_KEY}/orders`,
      ]);
    }
  );
});

describe('alva trading keys --help', () => {
  it('carries the conversation flow, which the sandbox agent reads instead of the docs', async () => {
    const help = (await dispatchCli(client(), [
      'trading',
      'keys',
      '--help',
    ])) as { text: string };
    const text = help.text.replace(/\s+/g, ' ');
    expect(text).toContain(
      "the user's own conversations (an Alva channel, an IM direct chat)"
    );
    expect(text).toContain("'keys orders preview' every leg");
    expect(text).toContain('place sells first, then buys');
    expect(text).toContain(
      'call RequestTradingKey for "your Alva Agent" with exactly the plan\'s accounts, cash (the buys) and holdings (the sells), and a short expiry'
    );
    expect(text).toContain(
      "The user's next message resumes. Before any preview or place, 'keys describe --key-id <key_id the card gave>' must show the key"
    );
    expect(text).toContain('The passkey signature is the only confirmation');
    expect(text).toContain('Group chats cannot trade');
  });
});

describe('an unsigned RequestTradingKey card', () => {
  // RequestTradingKey makes a new key on every call: asking again for an
  // unsigned, unexpired card shows a second card, and two signed cards are
  // two keys (twice the cash and holdings).
  function guidesSafely(text: string, where: string): void {
    const flat = text.replace(/\s+/g, ' ');
    expect(flat, where).not.toMatch(/ask (the user )?again (for|to sign)/i);
    expect(flat, where).not.toMatch(/same key \(?(with )?RequestTradingKey/i);
    for (const again of flat.match(/RequestTradingKey again[^.;]*/g) ?? []) {
      expect(again, where).toContain("only after that card's key expired");
    }
  }

  it('is reminded, never requested again before its key expired: help and refusals', async () => {
    const help = (
      (await dispatchCli(client(), ['trading', 'keys', '--help'])) as {
        text: string;
      }
    ).text;
    fake({
      [`GET /me/trading-keys/${KEY}`]: () =>
        problem(404, 'NOT_FOUND', {
          reason: 'TRADING_KEY_NOT_FOUND',
          detail: 'no live key',
        }),
      'GET /me/trading-keys': () => page([]),
    });
    const notFound = await dispatchCli(client(), [
      'trading',
      'keys',
      'describe',
      '--key-id',
      KEY,
    ]).catch((e: Error) => e.message);
    const none = await dispatchCli(client(), [
      'trading',
      'keys',
      'describe',
    ]).catch((e: Error) => e.message);

    for (const [where, text] of [
      ['help', help],
      ['TRADING_KEY_NOT_FOUND', String(notFound)],
    ] as const) {
      expect(text.replace(/\s+/g, ' '), where).toContain(
        'remind the user to sign the card already shown'
      );
      expect(text.replace(/\s+/g, ' '), where).toContain(
        "RequestTradingKey again only after that card's key expired"
      );
      guidesSafely(text, where);
    }
    expect(String(none)).toContain(
      'if a RequestTradingKey card you showed is still unsigned and unexpired, remind the user to sign it'
    );
    guidesSafely(String(none), 'no key');
  });
});
