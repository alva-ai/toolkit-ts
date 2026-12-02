import { afterEach, describe, expect, it } from 'vitest';
import { AlvaClient } from '../../src/client.js';
import { dispatchCli as dispatchSystem } from '../../src/cli/dispatch.js';
import { dispatch as dispatchEmbedded } from '../../src/cli/embeddedDispatch.js';
import { CliUsageError } from '../../src/error.js';
import { REQUEST_ID } from '../accountV2.js';
import { fakeV2 } from '../fakeV2.js';
import {
  aDigestRun,
  aHeldDelivery,
  aHeldPage,
  DELIVERY,
  DIGEST,
  INBOX,
} from '../stewardV2.js';

let restore: (() => void) | undefined;
afterEach(() => restore?.());

const SECOND = 'steward_delivery_001xm';

function attached(): AlvaClient {
  return new AlvaClient({ apiKey: 'alva_test', originInboxPath: INBOX });
}

function serve(routes: Parameters<typeof fakeV2>[0]) {
  const fake = fakeV2(routes);
  restore = fake.restore;
  return fake;
}

describe('steward CLI on /api/v2/steward', () => {
  it.each(['embedded', 'system'])(
    'pending reads every held page with one window through the %s CLI',
    async (surface) => {
      const fake = serve({
        'GET /steward/held-deliveries': [
          () => aHeldPage([aHeldDelivery()], 'p2'),
          // A later page's window does not replace the first page's.
          () =>
            aHeldPage([aHeldDelivery({ id: SECOND })], null, {
              windowStartsAt: '2026-09-20T00:00:00Z',
              windowEndsAt: '2026-09-21T00:00:00Z',
            }),
        ],
      });
      const result =
        surface === 'embedded'
          ? await dispatchEmbedded(attached(), ['steward', 'pending'])
          : await dispatchSystem(attached(), [
              'steward',
              'pending',
              '--inbox-path',
              INBOX,
            ]);
      expect(result).toEqual({
        items: [aHeldDelivery(), aHeldDelivery({ id: SECOND })],
        windowStartsAt: '2026-09-15T13:00:00Z',
        windowEndsAt: '2026-09-16T13:00:00Z',
      });
      expect(fake.calls.map((c) => Object.fromEntries(c.query))).toEqual([
        { inboxPath: INBOX },
        { inboxPath: INBOX, pageToken: 'p2' },
      ]);
    }
  );

  it('pending bounds the first page with --since and --until, keeping milliseconds', async () => {
    const fake = serve({
      'GET /steward/held-deliveries': () => aHeldPage([]),
    });
    await dispatchSystem(attached(), [
      'steward',
      'pending',
      '--inbox-path',
      INBOX,
      '--since',
      '2026-09-16T07:33:59.123Z',
      '--until',
      '2026-09-16T16:33:59.456+08:00',
      '--first',
      '20',
    ]);
    expect(Object.fromEntries(fake.calls[0].query)).toEqual({
      inboxPath: INBOX,
      from: '2026-09-16T07:33:59.123Z',
      to: '2026-09-16T08:33:59.456Z',
      pageSize: '20',
    });
  });

  it('pending takes --first from 1 to 100, as before', async () => {
    const fake = serve({
      'GET /steward/held-deliveries': () => aHeldPage([]),
    });
    for (const value of ['0', '101', '1.5', 'ten', '']) {
      await expect(
        dispatchSystem(attached(), [
          'steward',
          'pending',
          '--inbox-path',
          INBOX,
          '--first',
          value,
        ])
      ).rejects.toMatchObject({
        code: 'INVALID_ARGUMENT',
        status: 400,
        message: 'first must be an integer between 1 and 100',
      });
    }
    expect(fake.calls).toEqual([]);
    await dispatchSystem(attached(), [
      'steward',
      'pending',
      '--inbox-path',
      INBOX,
      '--first',
      '100',
    ]);
    expect(fake.calls[0].query.get('pageSize')).toBe('100');
  });

  it('rejects --since/--until that are not RFC 3339 with a timezone', async () => {
    const fake = serve({});
    for (const value of [
      '2026-09-15T12:00:00',
      'yesterday',
      '2026-13-01T00:00:00Z',
      '1788710000',
    ]) {
      await expect(
        dispatchEmbedded(attached(), ['steward', 'pending', '--until', value])
      ).rejects.toThrow(/RFC 3339/);
    }
    expect(fake.calls).toEqual([]);
  });

  it('does not expose continuation cursors in the model-facing pending command', async () => {
    const fake = serve({});
    await expect(
      dispatchEmbedded(attached(), ['steward', 'pending', '--after', 'c1'])
    ).rejects.toThrow(/--after is not supported/);
    expect(fake.calls).toEqual([]);
  });

  it('pending --digest-run-id reads the run coverage, every page, as a list', async () => {
    const fake = serve({
      [`GET /steward/digests/${DIGEST}/pending-deliveries`]: [
        () => ({ items: [aHeldDelivery()], nextPageToken: 'p2' }),
        () => ({ items: [aHeldDelivery({ id: SECOND })], nextPageToken: null }),
      ],
    });
    expect(
      await dispatchEmbedded(attached(), [
        'steward',
        'pending',
        '--digest-run-id',
        DIGEST,
      ])
    ).toEqual([aHeldDelivery(), aHeldDelivery({ id: SECOND })]);
    expect(fake.calls.map((c) => Object.fromEntries(c.query))).toEqual([
      { inboxPath: INBOX, pageSize: '100' },
      { inboxPath: INBOX, pageSize: '100', pageToken: 'p2' },
    ]);
  });

  it('decide posts the upper-case decision for the host-attached Inbox', async () => {
    const fake = serve({
      [`POST /steward/deliveries/${DELIVERY}/decision`]: () => ({
        id: DELIVERY,
        state: 'consumed',
      }),
    });
    expect(
      await dispatchEmbedded(attached(), [
        'steward',
        'decide',
        '--delivery-id',
        DELIVERY,
        '--decision',
        'immediate',
        '--reason',
        'guidance cut',
      ])
    ).toEqual({ id: DELIVERY, state: 'consumed' });
    expect(fake.calls[0].body).toEqual({
      inboxPath: INBOX,
      decision: 'IMMEDIATE',
      reason: 'guidance cut',
    });
    await expect(
      dispatchEmbedded(attached(), [
        'steward',
        'decide',
        '--delivery-id',
        DELIVERY,
        '--decision',
        'later',
        '--reason',
        'x',
      ])
    ).rejects.toThrow(/--decision must be one of immediate, digest, suppress/);
    expect(fake.calls).toHaveLength(1);
  });

  it('forward and send keep the caller --request-id as the Idempotency-Key on a retry', async () => {
    const fake = serve({
      [`POST /steward/deliveries/${DELIVERY}/forward`]: () => ({
        id: DELIVERY,
        state: 'sent',
        channelMessageId: '77',
      }),
      'POST /steward/messages': () => ({
        channelMessageId: '78',
        briefKey: 'brief-1',
      }),
    });
    for (let retry = 0; retry < 2; retry++) {
      await dispatchEmbedded(attached(), [
        'steward',
        'forward',
        '--delivery-id',
        DELIVERY,
        '--request-id',
        REQUEST_ID,
      ]);
      expect(
        await dispatchEmbedded(attached(), [
          'steward',
          'send',
          '--delivery-ids',
          `${DELIVERY}, ${SECOND}`,
          '--body',
          'Two moves',
          '--request-id',
          REQUEST_ID,
        ])
      ).toEqual({ channelMessageId: '78', briefKey: 'brief-1' });
    }
    expect(fake.calls.map((c) => c.headers['Idempotency-Key'])).toEqual(
      Array(4).fill(`"${REQUEST_ID}"`)
    );
    expect(fake.calls[0].body).toEqual({ inboxPath: INBOX });
    expect(fake.calls[1].body).toEqual({
      inboxPath: INBOX,
      body: 'Two moves',
      deliveryIds: [DELIVERY, SECOND],
    });
  });

  it('send without --delivery-ids posts a For-You-only Brief with a new key', async () => {
    const fake = serve({
      'POST /steward/messages': () => ({
        channelMessageId: '78',
        briefKey: 'brief-2',
      }),
    });
    await dispatchEmbedded(attached(), [
      'steward',
      'send',
      '--body',
      'For You only',
    ]);
    expect(fake.calls[0].body).toEqual({
      inboxPath: INBOX,
      body: 'For You only',
      deliveryIds: [],
    });
    expect(fake.calls[0].headers['Idempotency-Key']).toMatch(
      /^"[0-9a-f-]{36}"$/
    );
  });

  it('briefed records the Brief by its key and prints ok', async () => {
    const fake = serve({ 'POST /steward/briefings': () => ({}) });
    expect(
      await dispatchEmbedded(attached(), [
        'steward',
        'briefed',
        '--digest-run-id',
        'brief-1',
        '--delivery-ids',
        `${DELIVERY},${SECOND}`,
      ])
    ).toEqual({ ok: true });
    expect(fake.calls[0].body).toEqual({
      inboxPath: INBOX,
      deliveryIds: [DELIVERY, SECOND],
      briefKey: 'brief-1',
    });
  });

  it('status and durable send address the run by its Digest ID', async () => {
    const fake = serve({
      [`GET /steward/digests/${DIGEST}`]: () => aDigestRun(),
      [`POST /steward/digests/${DIGEST}/publish`]: [
        () => aDigestRun({ state: 'SENT', channelMessageId: '90' }),
        () => aDigestRun({ state: 'INTENTIONALLY_EMPTY' }),
      ],
    });
    expect(
      await dispatchEmbedded(attached(), [
        'steward',
        'status',
        '--digest-run-id',
        DIGEST,
      ])
    ).toEqual(aDigestRun());
    await dispatchEmbedded(attached(), [
      'steward',
      'send',
      '--digest-run-id',
      DIGEST,
      '--delivery-ids',
      DELIVERY,
      '--body',
      'Brief',
    ]);
    await dispatchEmbedded(attached(), [
      'steward',
      'send',
      '--digest-run-id',
      DIGEST,
    ]);
    expect(fake.calls[0].query.get('inboxPath')).toBe(INBOX);
    expect(fake.calls.slice(1).map((c) => c.body)).toEqual([
      { inboxPath: INBOX, deliveryIds: [DELIVERY], body: 'Brief' },
      { inboxPath: INBOX, deliveryIds: [] },
    ]);
  });

  it('embedded commands refuse to run without a host Inbox or with overrides', async () => {
    const fake = serve({});
    await expect(
      dispatchEmbedded(new AlvaClient({ apiKey: 'alva_test' }), [
        'steward',
        'pending',
      ])
    ).rejects.toThrow(CliUsageError);
    await expect(
      dispatchEmbedded(attached(), [
        'steward',
        'pending',
        '--inbox-path',
        INBOX,
      ])
    ).rejects.toThrow(CliUsageError);
    expect(fake.calls).toEqual([]);
  });

  it('terminal commands require an explicit --inbox-path', async () => {
    const fake = serve({});
    await expect(
      dispatchSystem(new AlvaClient({ apiKey: 'alva_test' }), [
        'steward',
        'forward',
        '--delivery-id',
        DELIVERY,
      ])
    ).rejects.toThrow(/--inbox-path is required/);
    expect(fake.calls).toEqual([]);
  });

  it('sends no credential header on a sandbox run route (keyless mode)', async () => {
    const fake = serve({
      [`POST /steward/deliveries/${DELIVERY}/decision`]: () => ({
        id: DELIVERY,
        state: 'consumed',
      }),
    });
    const client = new AlvaClient({
      baseUrl: 'http://127.0.0.1:4318',
      originInboxPath: INBOX,
    });
    await dispatchEmbedded(client, [
      'steward',
      'decide',
      '--delivery-id',
      DELIVERY,
      '--decision',
      'suppress',
      '--reason',
      'noise',
    ]);
    expect(Object.keys(fake.calls[0].headers)).not.toContain('X-Alva-Api-Key');
  });
});
