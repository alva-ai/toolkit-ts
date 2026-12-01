import { afterEach, describe, expect, it } from 'vitest';
import { AlvaClient } from '../../src/client.js';
import { REQUEST_ID } from '../accountV2.js';
import { fakeV2, problem } from '../fakeV2.js';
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

function client() {
  return new AlvaClient({ apiKey: 'key', baseUrl: 'https://api.test' });
}

describe('StewardResource (/api/v2/steward)', () => {
  it('decide() posts the decision for one delivery', async () => {
    const fake = fakeV2({
      [`POST /steward/deliveries/${DELIVERY}/decision`]: () => ({
        id: DELIVERY,
        state: 'consumed',
      }),
    });
    restore = fake.restore;
    expect(
      await client().steward.decide(DELIVERY, {
        inboxPath: INBOX,
        decision: 'IMMEDIATE',
        reason: 'guidance cut',
      })
    ).toEqual({ id: DELIVERY, state: 'consumed' });
    expect(fake.calls[0].body).toEqual({
      inboxPath: INBOX,
      decision: 'IMMEDIATE',
      reason: 'guidance cut',
    });
  });

  it('names a delivery as one path segment', async () => {
    const fake = fakeV2({
      'POST /steward/deliveries/a%2Fb/decision': () => ({
        id: DELIVERY,
        state: 'consumed',
      }),
    });
    restore = fake.restore;
    await client().steward.decide('a/b', {
      inboxPath: INBOX,
      decision: 'SUPPRESS',
      reason: 'noise',
    });
    expect(fake.calls).toHaveLength(1);
  });

  it('forward() and sendMessage() send the caller key as the Idempotency-Key', async () => {
    const fake = fakeV2({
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
    restore = fake.restore;
    const steward = client().steward;
    expect(
      await steward.forward(
        DELIVERY,
        { inboxPath: INBOX },
        { idempotencyKey: REQUEST_ID }
      )
    ).toEqual({ id: DELIVERY, state: 'sent', channelMessageId: '77' });
    expect(
      await steward.sendMessage(
        { inboxPath: INBOX, body: 'Two moves', deliveryIds: [DELIVERY] },
        { idempotencyKey: REQUEST_ID }
      )
    ).toEqual({ channelMessageId: '78', briefKey: 'brief-1' });
    expect(fake.calls.map((c) => c.headers['Idempotency-Key'])).toEqual([
      `"${REQUEST_ID}"`,
      `"${REQUEST_ID}"`,
    ]);
    expect(fake.calls[0].body).toEqual({ inboxPath: INBOX });
    expect(fake.calls[1].body).toEqual({
      inboxPath: INBOX,
      body: 'Two moves',
      deliveryIds: [DELIVERY],
    });
  });

  it('recordBriefing() closes a legacy Daily Brief by its brief key', async () => {
    const fake = fakeV2({ 'POST /steward/briefings': () => ({}) });
    restore = fake.restore;
    expect(
      await client().steward.recordBriefing({
        inboxPath: INBOX,
        deliveryIds: [DELIVERY],
        briefKey: 'brief-1',
      })
    ).toEqual({});
    expect(fake.calls[0].body).toEqual({
      inboxPath: INBOX,
      deliveryIds: [DELIVERY],
      briefKey: 'brief-1',
    });
  });

  it('heldDeliveries() reads one page with its window query', async () => {
    const page = aHeldPage([aHeldDelivery()], 'p2');
    const fake = fakeV2({ 'GET /steward/held-deliveries': () => page });
    restore = fake.restore;
    expect(
      await client().steward.heldDeliveries({
        inboxPath: INBOX,
        from: '2026-09-15T13:00:00.000Z',
        to: '2026-09-16T13:00:00.000Z',
        pageSize: 20,
      })
    ).toEqual(page);
    expect(Object.fromEntries(fake.calls[0].query)).toEqual({
      inboxPath: INBOX,
      from: '2026-09-15T13:00:00.000Z',
      to: '2026-09-16T13:00:00.000Z',
      pageSize: '20',
    });
  });

  it('reads a Daily Brief run, its coverage and first-run context by Digest ID', async () => {
    const fake = fakeV2({
      [`GET /steward/digests/${DIGEST}`]: () => aDigestRun(),
      [`GET /steward/digests/${DIGEST}/pending-deliveries`]: () => ({
        items: [aHeldDelivery()],
        nextPageToken: null,
      }),
      [`GET /steward/digests/${DIGEST}/first-context`]: () => ({
        snapshot: '{}',
        sha256: 'f'.repeat(64),
      }),
    });
    restore = fake.restore;
    const steward = client().steward;
    expect(await steward.digest(DIGEST, { inboxPath: INBOX })).toEqual(
      aDigestRun()
    );
    expect(
      await steward.digestPendingDeliveries(DIGEST, {
        inboxPath: INBOX,
        pageSize: 100,
      })
    ).toEqual({ items: [aHeldDelivery()], nextPageToken: null });
    expect(
      await steward.digestFirstContext(DIGEST, { inboxPath: INBOX })
    ).toEqual({ snapshot: '{}', sha256: 'f'.repeat(64) });
    expect(fake.calls.map((c) => c.query.get('inboxPath'))).toEqual([
      INBOX,
      INBOX,
      INBOX,
    ]);
    expect(fake.calls[1].query.get('pageSize')).toBe('100');
  });

  it('publishDigest() posts the reviewed coverage, with or without a body', async () => {
    const fake = fakeV2({
      [`POST /steward/digests/${DIGEST}/publish`]: [
        () => aDigestRun({ state: 'SENT', channelMessageId: '90' }),
        () => aDigestRun({ state: 'INTENTIONALLY_EMPTY' }),
      ],
    });
    restore = fake.restore;
    const steward = client().steward;
    await steward.publishDigest(DIGEST, {
      inboxPath: INBOX,
      deliveryIds: [DELIVERY],
      body: 'Brief',
    });
    expect(
      await steward.publishDigest(DIGEST, {
        inboxPath: INBOX,
        deliveryIds: [],
      })
    ).toMatchObject({ state: 'INTENTIONALLY_EMPTY' });
    expect(fake.calls.map((c) => c.body)).toEqual([
      { inboxPath: INBOX, deliveryIds: [DELIVERY], body: 'Brief' },
      { inboxPath: INBOX, deliveryIds: [] },
    ]);
  });

  it('throws the problem of a refused call', async () => {
    const fake = fakeV2({
      [`POST /steward/deliveries/${DELIVERY}/decision`]: () =>
        problem(404, 'NOT_FOUND'),
    });
    restore = fake.restore;
    await expect(
      client().steward.decide(DELIVERY, {
        inboxPath: INBOX,
        decision: 'DIGEST',
        reason: 'later',
      })
    ).rejects.toMatchObject({ code: 'NOT_FOUND', status: 404 });
  });
});
