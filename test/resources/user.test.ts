import { afterEach, describe, it, expect } from 'vitest';
import { AlvaClient } from '../../src/client.js';
import { aMe } from '../accountV2.js';
import { fakeV2, problem } from '../fakeV2.js';

let restore: (() => void) | undefined;
afterEach(() => restore?.());

function client() {
  return new AlvaClient({ apiKey: 'key', baseUrl: 'https://api.test' });
}

describe('UserResource', () => {
  it('me() returns the /api/v2 Me as the route answers it', async () => {
    const fake = fakeV2({ 'GET /me': () => aMe() });
    restore = fake.restore;
    expect(await client().user.me()).toEqual(aMe());
    expect(fake.calls.map((c) => `${c.method} ${c.path}`)).toEqual(['GET /me']);
  });

  it('originSession() sends the origin session number and returns its Session ID', async () => {
    const fake = fakeV2({
      'GET /me/origin-session': () => ({
        id: 'session_0abc',
        channelId: 'channel_0ch',
      }),
    });
    restore = fake.restore;
    const c = new AlvaClient({
      apiKey: 'key',
      baseUrl: 'https://api.test',
      originSessionId: '123',
    });
    expect(await c.user.originSession()).toEqual({
      id: 'session_0abc',
      channelId: 'channel_0ch',
    });
    expect(fake.calls[0].headers['X-Alva-Origin-Session-Id']).toBe('123');
  });

  it('_username() reads the account once and retries after a failure', async () => {
    const fake = fakeV2({
      'GET /me': [() => problem(400, 'INVALID_ARGUMENT'), () => aMe()],
    });
    restore = fake.restore;
    const c = client();
    await expect(c.user._username()).rejects.toMatchObject({
      code: 'INVALID_ARGUMENT',
    });
    expect(await c.user._username()).toBe('alice');
    expect(await c.user._username()).toBe('alice');
    expect(fake.calls).toHaveLength(2);
  });
});
