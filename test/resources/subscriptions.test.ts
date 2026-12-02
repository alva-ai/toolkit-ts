import { afterEach, describe, it, expect, vi } from 'vitest';
import { AlvaClient } from '../../src/client.js';
import { anAutomation } from '../automationV2.js';
import { fakeV2, problem } from '../fakeV2.js';
import {
  aPlaybookFollow,
  aSubscription,
  AUTOMATION,
  PLAYBOOK,
} from '../socialV2.js';

let restore: (() => void) | undefined;
afterEach(() => restore?.());

function client() {
  return new AlvaClient({ apiKey: 'key', baseUrl: 'https://api.test' });
}

describe('SubscriptionsResource', () => {
  it('followPlaybook() and unfollowPlaybook() take the Playbook ID', async () => {
    const fake = fakeV2({
      'POST /me/followed-playbooks': () => aPlaybookFollow(),
      [`DELETE /me/followed-playbooks/${PLAYBOOK}`]: () =>
        aPlaybookFollow({ following: false, followedAt: null }),
    });
    restore = fake.restore;
    const c = client();
    expect(await c.subscriptions.followPlaybook(PLAYBOOK)).toEqual(
      aPlaybookFollow()
    );
    expect(await c.subscriptions.unfollowPlaybook(PLAYBOOK)).toMatchObject({
      following: false,
    });
    expect(fake.calls[0].body).toEqual({ playbookId: PLAYBOOK });
  });

  it('list() and follows() return their pages', async () => {
    const subscriptions = { items: [aSubscription()], nextPageToken: 'p2' };
    const follows = {
      items: [
        {
          id: PLAYBOOK,
          ownerUsername: 'alice',
          slug: 'btc-dashboard',
          displayName: 'BTC Dashboard',
          followedAt: null,
        },
      ],
      nextPageToken: null,
    };
    const fake = fakeV2({
      'GET /me/notification-subscriptions': () => subscriptions,
      'GET /me/followed-playbooks': () => follows,
    });
    restore = fake.restore;
    const c = client();
    expect(await c.subscriptions.list({ pageSize: 1 })).toEqual(subscriptions);
    expect(await c.subscriptions.follows({ pageToken: 't' })).toEqual(follows);
  });

  it('subscribeBatch() posts the Subscription and returns the SubscribeResponse', async () => {
    const answer = { subscriptions: [aSubscription()] };
    const fake = fakeV2({
      'POST /me/notification-subscriptions': () => answer,
    });
    restore = fake.restore;
    const body = { automationIds: [AUTOMATION], channelId: 'channel_0ch' };
    expect(await client().subscriptions.subscribeBatch(body)).toEqual(answer);
    expect(fake.calls[0].body).toEqual(body);
  });

  it('unsubscribeBatch() removes every destination of the automations', async () => {
    const other = aSubscription({
      id: 'notification_subscription_0x',
      automationId: 'automation_0x',
    });
    const email = aSubscription({
      id: 'notification_subscription_0e',
      channelId: 'channel_0ch',
    });
    const fake = fakeV2({
      'GET /me/notification-subscriptions': [
        () => ({ items: [aSubscription(), other], nextPageToken: 'p2' }),
        () => ({ items: [email], nextPageToken: null }),
      ],
      'DELETE /me/notification-subscriptions/notification_subscription_0n':
        () => ({ id: 'notification_subscription_0n' }),
      'DELETE /me/notification-subscriptions/notification_subscription_0e':
        () => ({ id: 'notification_subscription_0e' }),
    });
    restore = fake.restore;
    expect(await client().subscriptions.unsubscribeBatch([AUTOMATION])).toEqual(
      [
        { id: 'notification_subscription_0n' },
        { id: 'notification_subscription_0e' },
      ]
    );
    expect(fake.calls[1].query.get('pageToken')).toBe('p2');
    expect(fake.calls.filter((call) => call.method === 'DELETE')).toHaveLength(
      2
    );
  });
});

describe('SubscriptionsResource by owner and name', () => {
  const BY_NAME = 'GET /automations/by-name/alice/btc-ema';
  const LIST = 'GET /me/notification-subscriptions';
  const REMOVE_ALL = 'DELETE /me/notification-subscriptions';
  const removedAll = (c: {
    method: string;
    path: string;
    query: URLSearchParams;
  }) =>
    c.method === 'DELETE' ? [c.path, c.query.get('automationId')] : undefined;

  it('subscribeFeed() resolves the Automation and subscribes it, on a channel when given', async () => {
    const answer = { subscriptions: [aSubscription()] };
    const fake = fakeV2({
      'GET /automations/by-name/alice/btc%20ema': () => anAutomation(),
      'POST /me/notification-subscriptions': () => answer,
    });
    restore = fake.restore;
    const c = client();
    expect(await c.subscriptions.subscribeFeed('alice', 'btc ema')).toEqual(
      answer
    );
    await c.subscriptions.subscribeFeed('alice', 'btc ema', {
      channelId: 'channel_0ch',
    });
    expect(fake.calls.map((call) => `${call.method} ${call.path}`)).toEqual([
      'GET /automations/by-name/alice/btc%20ema',
      'POST /me/notification-subscriptions',
      'GET /automations/by-name/alice/btc%20ema',
      'POST /me/notification-subscriptions',
    ]);
    expect(fake.calls[1].body).toEqual({ automationIds: [AUTOMATION] });
    expect(fake.calls[3].body).toEqual({
      automationIds: [AUTOMATION],
      channelId: 'channel_0ch',
    });
  });

  it('unsubscribeFeed() removes every binding of a readable Automation', async () => {
    const fake = fakeV2({
      [BY_NAME]: () => anAutomation(),
      [REMOVE_ALL]: () => ({}),
    });
    restore = fake.restore;
    expect(
      await client().subscriptions.unsubscribeFeed('alice', 'btc-ema')
    ).toEqual({ automationId: AUTOMATION });
    expect(fake.calls.map((call) => `${call.method} ${call.path}`)).toEqual([
      BY_NAME,
      REMOVE_ALL,
    ]);
    expect(fake.calls[1].query.get('automationId')).toBe(AUTOMATION);
  });

  it.each([
    ['NOT_FOUND', 404],
    ['PERMISSION_DENIED', 403],
  ])(
    'unsubscribeFeed() falls back to the subscriptions naming it when by-name answers %s',
    async (code, status) => {
      const unreadable = 'automation_0p';
      const fake = fakeV2({
        [BY_NAME]: () => problem(status, code),
        [LIST]: [
          () => ({
            items: [
              aSubscription({
                id: 'notification_subscription_0p1',
                automationId: unreadable,
              }),
              aSubscription({
                id: 'notification_subscription_0zz',
                automationId: 'automation_0zz',
                automationName: 'other',
              }),
            ],
            nextPageToken: 'p2',
          }),
          () => ({
            items: [
              aSubscription({
                id: 'notification_subscription_0p2',
                automationId: unreadable,
                channelId: 'channel_0ch',
              }),
            ],
            nextPageToken: null,
          }),
        ],
        [`GET /automations/${unreadable}`]: () => problem(status, code),
        [REMOVE_ALL]: () => ({}),
      });
      restore = fake.restore;
      expect(
        await client().subscriptions.unsubscribeFeed('alice', 'btc-ema')
      ).toEqual({ automationId: unreadable });
      expect(fake.calls.map((call) => `${call.method} ${call.path}`)).toEqual([
        BY_NAME,
        LIST,
        LIST,
        `GET /automations/${unreadable}`,
        REMOVE_ALL,
      ]);
      expect(fake.calls[2].query.get('pageToken')).toBe('p2');
      expect(fake.calls.map(removedAll).filter(Boolean)).toEqual([
        ['/me/notification-subscriptions', unreadable],
      ]);
    }
  );

  it('unsubscribeFeed() never removes a readable Automation of the same name', async () => {
    const fake = fakeV2({
      [BY_NAME]: () => problem(404, 'NOT_FOUND'),
      [LIST]: () => ({
        items: [aSubscription({ automationId: 'automation_0b0b' })],
        nextPageToken: null,
      }),
      'GET /automations/automation_0b0b': () =>
        anAutomation({ id: 'automation_0b0b', name: 'btc-ema' }),
    });
    restore = fake.restore;
    const error = await client()
      .subscriptions.unsubscribeFeed('alice', 'btc-ema')
      .catch((e: unknown) => e);
    expect(error).toMatchObject({ code: 'NOT_FOUND', status: 404 });
    expect((error as Error).message).toMatch(/alice\/btc-ema/);
    expect((error as Error).cause).toMatchObject({ code: 'NOT_FOUND' });
    expect(fake.calls.map(removedAll).filter(Boolean)).toEqual([]);
  });

  it('unsubscribeFeed() removes only the unreadable one of two same-named Automations', async () => {
    const fake = fakeV2({
      [BY_NAME]: () => problem(403, 'PERMISSION_DENIED'),
      [LIST]: () => ({
        items: [
          aSubscription({
            id: 'notification_subscription_0b',
            automationId: 'automation_0b0b',
          }),
          aSubscription({
            id: 'notification_subscription_0a',
            automationId: 'automation_0a1',
          }),
        ],
        nextPageToken: null,
      }),
      'GET /automations/automation_0b0b': () =>
        anAutomation({ id: 'automation_0b0b', name: 'btc-ema' }),
      'GET /automations/automation_0a1': () =>
        problem(403, 'PERMISSION_DENIED'),
      [REMOVE_ALL]: () => ({}),
    });
    restore = fake.restore;
    expect(
      await client().subscriptions.unsubscribeFeed('alice', 'btc-ema')
    ).toEqual({ automationId: 'automation_0a1' });
    expect(fake.calls.map(removedAll).filter(Boolean)).toEqual([
      ['/me/notification-subscriptions', 'automation_0a1'],
    ]);
  });

  it('unsubscribeFeed() refuses several unreadable Automations of the same name', async () => {
    const fake = fakeV2({
      [BY_NAME]: () => problem(403, 'PERMISSION_DENIED'),
      [LIST]: () => ({
        items: [
          aSubscription({ automationId: 'automation_0x' }),
          aSubscription({ automationId: 'automation_0y' }),
        ],
        nextPageToken: null,
      }),
      'GET /automations/automation_0x': () => problem(404, 'NOT_FOUND'),
      'GET /automations/automation_0y': () => problem(403, 'PERMISSION_DENIED'),
    });
    restore = fake.restore;
    const error = await client()
      .subscriptions.unsubscribeFeed('alice', 'btc-ema')
      .catch((e: unknown) => e);
    expect(error).toMatchObject({
      code: 'INVALID_ARGUMENT',
      status: 400,
      details: { automationIds: ['automation_0x', 'automation_0y'] },
    });
    expect((error as Error).message).toMatch(/--automation-ids/);
    expect(fake.calls.map(removedAll).filter(Boolean)).toEqual([]);
  });

  it('unsubscribeFeed() reports a deleted Automation (no name) as not subscribed', async () => {
    const fake = fakeV2({
      [BY_NAME]: () => problem(404, 'NOT_FOUND'),
      [LIST]: () => ({
        items: [
          aSubscription({
            automationName: null,
            automationStatus: 'UNSPECIFIED',
            targetStatus: 'TARGET_DELETED',
          }),
        ],
        nextPageToken: null,
      }),
    });
    restore = fake.restore;
    await expect(
      client().subscriptions.unsubscribeFeed('alice', 'btc-ema')
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });
    expect(fake.calls.map((call) => `${call.method} ${call.path}`)).toEqual([
      BY_NAME,
      LIST,
    ]);
  });

  it('unsubscribeFeed() does not fall back on other failures', async () => {
    const fake = fakeV2({
      [BY_NAME]: [
        () =>
          problem(403, 'INSUFFICIENT_PERMISSION', {
            requiredPermission: 'automation:read',
          }),
        () => problem(400, 'INVALID_ARGUMENT'),
      ],
    });
    restore = fake.restore;
    const c = client();
    await expect(
      c.subscriptions.unsubscribeFeed('alice', 'btc-ema')
    ).rejects.toMatchObject({
      code: 'INSUFFICIENT_PERMISSION',
      requiredPermission: 'automation:read',
    });
    await expect(
      c.subscriptions.unsubscribeFeed('alice', 'btc-ema')
    ).rejects.toMatchObject({ code: 'INVALID_ARGUMENT' });
    expect(fake.calls).toHaveLength(2);
  });

  it('unsubscribeFeed() fails when a candidate Automation cannot be checked', async () => {
    const fake = fakeV2({
      [BY_NAME]: () => problem(404, 'NOT_FOUND'),
      [LIST]: () => ({
        items: [aSubscription({ automationId: 'automation_0x' })],
        nextPageToken: null,
      }),
      'GET /automations/automation_0x': () => problem(400, 'INVALID_ARGUMENT'),
    });
    restore = fake.restore;
    await expect(
      client().subscriptions.unsubscribeFeed('alice', 'btc-ema')
    ).rejects.toMatchObject({ code: 'INVALID_ARGUMENT' });
    expect(fake.calls.map(removedAll).filter(Boolean)).toEqual([]);
  });

  it('unsubscribeAutomation() removes every binding of the Automation', async () => {
    const fake = fakeV2({ [REMOVE_ALL]: () => ({}) });
    restore = fake.restore;
    expect(
      await client().subscriptions.unsubscribeAutomation(AUTOMATION)
    ).toEqual({});
    expect(fake.calls[0].query.get('automationId')).toBe(AUTOMATION);
  });
});

describe('client.v1.subscriptions', () => {
  it('subscribeFeed() and unsubscribeFeed() keep /api/v1 by owner and name', async () => {
    const c = new AlvaClient({ apiKey: 'key' });
    const request = vi.spyOn(c, '_request').mockResolvedValue({ ok: true });
    await c.v1.subscriptions.subscribeFeed({
      username: 'alice',
      name: 'btc ema',
      channelId: '7',
    });
    await c.v1.subscriptions.unsubscribeFeed({
      username: 'alice',
      name: 'btc ema',
    });
    expect(request.mock.calls).toEqual([
      [
        'POST',
        '/api/v1/subscriptions/feed/alice/btc%20ema',
        { body: { channel_id: '7' } },
      ],
      ['DELETE', '/api/v1/subscriptions/feed/alice/btc%20ema'],
    ]);
  });
});
