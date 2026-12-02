import { afterEach, describe, it, expect } from 'vitest';
import { AlvaClient } from '../../src/client.js';
import { fakeV2 } from '../fakeV2.js';
import { aGroupChange, aGroupChat } from '../socialV2.js';
import { v2 } from '../v2Schema.js';

let restore: (() => void) | undefined;
afterEach(() => restore?.());

describe('ChannelGroupSubscriptionsResource.getGroupChatHistory', () => {
  it('reads /api/v2/group-chat-history and returns the GroupChatHistory', async () => {
    const history = v2('GroupChatHistory', {
      messages: [
        {
          senderName: 'bob',
          content: 'gm',
          mediaSummary: null,
          sentAt: '2026-11-19T10:00:00.123Z',
          permalink: null,
          role: 'USER',
        },
      ],
    });
    const fake = fakeV2({ 'GET /group-chat-history': () => history });
    restore = fake.restore;
    const client = new AlvaClient({ apiKey: 'key' });
    const query = {
      app: 'TELEGRAM' as const,
      remoteChat: '-100123',
      from: '2026-11-19T10:00:00.123Z',
      to: '2026-11-19T10:01:00Z',
    };
    expect(
      await client.channelGroupSubscriptions.getGroupChatHistory(query)
    ).toEqual(history);
    expect(Object.fromEntries(fake.calls[0].query)).toEqual(query);
  });
});

describe('ChannelGroupSubscriptionsResource group alerts', () => {
  const client = () => new AlvaClient({ apiKey: 'key' });

  it('groupChat() reads the group of a Session', async () => {
    const fake = fakeV2({
      'GET /sessions/session_001xg/group-chat': () => aGroupChat(),
    });
    restore = fake.restore;
    expect(
      await client().channelGroupSubscriptions.groupChat('session_001xg')
    ).toEqual(aGroupChat());
  });

  it('subscribe() posts the Automation ID with an Idempotency-Key', async () => {
    const fake = fakeV2({
      'POST /sessions/session_001xg/group-subscriptions': () => aGroupChange(),
    });
    restore = fake.restore;
    expect(
      await client().channelGroupSubscriptions.subscribe(
        'session_001xg',
        'automation_0a'
      )
    ).toEqual(aGroupChange());
    expect(fake.calls[0].body).toEqual({ automationId: 'automation_0a' });
    expect(fake.calls[0].headers['Idempotency-Key']).toMatch(
      /^"[0-9a-f-]{36}"$/
    );
  });

  it('unsubscribe() deletes the Automation from the group', async () => {
    const fake = fakeV2({
      'DELETE /sessions/session_001xg/group-subscriptions/automation_0a': () =>
        aGroupChange({ applied: false, reason: 'not the group admin' }),
    });
    restore = fake.restore;
    expect(
      await client().channelGroupSubscriptions.unsubscribe(
        'session_001xg',
        'automation_0a'
      )
    ).toMatchObject({ applied: false, reason: 'not the group admin' });
  });
});
