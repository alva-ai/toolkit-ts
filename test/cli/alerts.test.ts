import { afterEach, describe, expect, it } from 'vitest';
import { AlvaClient } from '../../src/client.js';
import { dispatchCli } from '../../src/cli/dispatch.js';
import { dispatch as dispatchEmbedded } from '../../src/cli/embeddedDispatch.js';
import { AlvaError } from '../../src/error.js';
import { aDelivery } from '../accountV2.js';
import { anAutomation } from '../automationV2.js';
import { fakeV2, problem, type V2Call } from '../fakeV2.js';
import { aGroupChange, aGroupChat, aSubscription } from '../socialV2.js';

// The feed alert and group alert commands on /api/v2, end to end through the
// fake gateway, in keyless mode: a sandbox run's loopback route attaches the
// run's execution token, so the CLI sends no credential header.

const RUN_ROUTE = 'http://127.0.0.1:4318';
const AUTOMATION = 'automation_0abc';
const BY_NAME = 'GET /automations/by-name/alice/btc-ema';

let restore = () => {};
afterEach(() => restore());

function keyless(
  origin: { sessionId?: string; kind?: string } = {}
): AlvaClient {
  return new AlvaClient({
    baseUrl: RUN_ROUTE,
    originSessionId: origin.sessionId,
    originSessionKind: origin.kind,
  });
}

const route = (c: V2Call) => `${c.method} ${c.path}`;
const credentialHeaders = (c: V2Call) =>
  Object.keys(c.headers).filter((h) =>
    /^(authorization|x-alva-api-key|x-pbsv|x-playbook-viewer)$/i.test(h)
  );

describe('feed alerts by owner and name on /api/v2', () => {
  it('enables, disables and reads the history of a feed with no credential header', async () => {
    const page = { items: [aDelivery()], nextPageToken: null };
    const subscribed = { subscriptions: [aSubscription()] };
    const fake = fakeV2({
      [BY_NAME]: () => anAutomation(),
      'POST /me/notification-subscriptions': () => subscribed,
      'DELETE /me/notification-subscriptions': () => ({}),
      'GET /me/notification-deliveries': () => page,
    });
    restore = fake.restore;
    const client = keyless();
    expect(client.brokered).toBe(true);

    await expect(
      dispatchCli(client, [
        'alert',
        'enable',
        '--automation',
        'alice/btc-ema',
        '--channel-id',
        'channel_0ch',
      ])
    ).resolves.toEqual(subscribed);
    await expect(
      dispatchCli(client, [
        'subscriptions',
        'subscribe-feed',
        '--username',
        'alice',
        '--name',
        'btc-ema',
      ])
    ).resolves.toEqual(subscribed);
    await expect(
      dispatchCli(client, ['alert', 'disable', '--automation', 'alice/btc-ema'])
    ).resolves.toEqual({ ok: true, automationId: AUTOMATION });
    await expect(
      dispatchCli(client, [
        'subscriptions',
        'unsubscribe-feed',
        '--username',
        'alice',
        '--name',
        'btc-ema',
      ])
    ).resolves.toEqual({ ok: true, automationId: AUTOMATION });
    await expect(
      dispatchCli(client, [
        'alert',
        'history',
        '--automation',
        'alice/btc-ema',
        '--status',
        'failed',
      ])
    ).resolves.toEqual(page);
    await expect(
      dispatchCli(client, [
        'notification-history',
        'list-feed',
        '--username',
        'alice',
        '--name',
        'btc-ema',
      ])
    ).resolves.toEqual(page);
    await expect(
      dispatchEmbedded(client, [
        'alert',
        'disable',
        '--automation',
        'alice/btc-ema',
      ])
    ).resolves.toEqual({ ok: true, automationId: AUTOMATION });

    expect(fake.calls.map(route)).toEqual([
      BY_NAME,
      'POST /me/notification-subscriptions',
      BY_NAME,
      'POST /me/notification-subscriptions',
      BY_NAME,
      'DELETE /me/notification-subscriptions',
      BY_NAME,
      'DELETE /me/notification-subscriptions',
      BY_NAME,
      'GET /me/notification-deliveries',
      BY_NAME,
      'GET /me/notification-deliveries',
      BY_NAME,
      'DELETE /me/notification-subscriptions',
    ]);
    expect(fake.calls[1].body).toEqual({
      automationIds: [AUTOMATION],
      channelId: 'channel_0ch',
    });
    expect(fake.calls[3].body).toEqual({ automationIds: [AUTOMATION] });
    expect(fake.calls[5].query.get('automationId')).toBe(AUTOMATION);
    expect(Object.fromEntries(fake.calls[9].query)).toEqual({
      automationId: AUTOMATION,
      status: 'FAILED',
    });
    expect(fake.calls.flatMap(credentialHeaders)).toEqual([]);
  });

  it('disables a feed it can no longer read through the subscription that names it', async () => {
    const gone = 'automation_0g';
    const fake = fakeV2({
      'GET /automations/by-name/alice/private-feed': () =>
        problem(404, 'NOT_FOUND'),
      'GET /me/notification-subscriptions': () => ({
        items: [
          aSubscription({ automationId: gone, automationName: 'private-feed' }),
        ],
        nextPageToken: null,
      }),
      [`GET /automations/${gone}`]: () => problem(403, 'PERMISSION_DENIED'),
      'DELETE /me/notification-subscriptions': () => ({}),
    });
    restore = fake.restore;
    await expect(
      dispatchCli(keyless(), [
        'alert',
        'disable',
        '--automation',
        'alice/private-feed',
      ])
    ).resolves.toEqual({ ok: true, automationId: gone });
    expect(fake.calls.at(-1)!.query.get('automationId')).toBe(gone);
  });
});

describe('alert group on /api/v2', () => {
  const GROUP = { sessionId: '2047213140224270336', kind: 'channel_group' };

  it('resolves the group Session from the origin session, then lists and changes its alerts', async () => {
    const fake = fakeV2({
      'GET /me/origin-session': () => ({ id: 'session_0grp', channelId: null }),
      'GET /sessions/session_0grp/group-chat': () => aGroupChat(),
      'POST /sessions/session_0grp/group-subscriptions': () => aGroupChange(),
      'DELETE /sessions/session_0grp/group-subscriptions/automation_0a': () =>
        aGroupChange({ applied: false, reason: 'not the group admin' }),
    });
    restore = fake.restore;
    const client = keyless(GROUP);

    await expect(
      dispatchCli(client, ['alert', 'group', 'list', '--json'])
    ).resolves.toEqual(aGroupChat());
    await expect(
      dispatchCli(client, [
        'alert',
        'group',
        'enable',
        '--automation-ids',
        'automation_0a',
      ])
    ).resolves.toEqual(aGroupChange());
    await expect(
      dispatchCli(client, [
        'alert',
        'group',
        'disable',
        '--automation-ids',
        'automation_0a',
      ])
    ).resolves.toMatchObject({ applied: false, reason: 'not the group admin' });

    expect(fake.calls.map(route)).toEqual([
      'GET /me/origin-session',
      'GET /sessions/session_0grp/group-chat',
      'GET /me/origin-session',
      'POST /sessions/session_0grp/group-subscriptions',
      'GET /me/origin-session',
      'DELETE /sessions/session_0grp/group-subscriptions/automation_0a',
    ]);
    expect(fake.calls[0].headers['X-Alva-Origin-Session-Id']).toBe(
      GROUP.sessionId
    );
    expect(fake.calls[3].body).toEqual({ automationId: 'automation_0a' });
    expect(fake.calls.flatMap(credentialHeaders)).toEqual([]);
  });

  it.each([
    ['list', []],
    ['enable', ['--automation-ids', 'automation_0a']],
    ['disable', ['--automation-ids', 'automation_0a']],
  ])(
    "refuses a group guest's 'alert group %s' with a clear message",
    async (leaf, flags) => {
      const fake = fakeV2({
        'GET /me/origin-session': () =>
          problem(403, 'INSUFFICIENT_PERMISSION', {
            requiredPermission: 'channel:read',
          }),
      });
      restore = fake.restore;
      const error = await dispatchCli(keyless(GROUP), [
        'alert',
        'group',
        leaf,
        ...flags,
      ]).catch((e: unknown) => e);
      expect(error).toBeInstanceOf(AlvaError);
      expect(error).toMatchObject({
        code: 'INSUFFICIENT_PERMISSION',
        status: 403,
        requiredPermission: 'channel:read',
      });
      expect((error as Error).message).toBe(
        `'alert group ${leaf}' is unavailable in this group turn: it runs as a group guest, not as the group's linked Alva account, and group guests cannot read or change group alerts. Ask the group's Alva admin to manage them.`
      );
      expect((error as Error).cause).toMatchObject({
        code: 'INSUFFICIENT_PERMISSION',
      });
      expect(fake.calls.map(route)).toEqual(['GET /me/origin-session']);
    }
  );

  it('keeps any other failure as the gateway answered it', async () => {
    const fake = fakeV2({
      'GET /me/origin-session': () => ({ id: 'session_0grp', channelId: null }),
      'GET /sessions/session_0grp/group-chat': () =>
        problem(403, 'PERMISSION_DENIED'),
    });
    restore = fake.restore;
    await expect(
      dispatchCli(keyless(GROUP), ['alert', 'group', 'list'])
    ).rejects.toMatchObject({
      code: 'PERMISSION_DENIED',
      message: 'PERMISSION_DENIED detail',
    });
  });
});
