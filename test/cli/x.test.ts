import { afterEach, describe, expect, it, vi } from 'vitest';
import { AlvaClient } from '../../src/client.js';
import { dispatchCli } from '../../src/cli/dispatch.js';
import { dispatch as embedded } from '../../src/cli/embeddedDispatch.js';
import { fakeV2, problem } from '../fakeV2.js';
import { page, xAccount, xConnection, xPost } from '../marketV2.js';

let restore = () => {};
afterEach(() => restore());

for (const [name, dispatch] of [
  ['terminal', dispatchCli],
  ['embedded', embedded],
] as const) {
  describe(`connected X ${name} contract`, () => {
    it('uses the real authenticated resource for defaults, continuation, and status', async () => {
      const client = new AlvaClient({ apiKey: 'host-key' });
      const fake = fakeV2({
        'GET /me/x-following': () => page([xAccount()], 'next'),
        'GET /me/x-connection': () => xConnection(),
        'GET /me/x-posts': () => page([xPost()]),
      });
      restore = fake.restore;
      expect(await dispatch(client, ['x', 'following'])).toEqual(
        page([xAccount()], 'next')
      );
      expect(fake.calls[0].query.toString()).toBe('');
      await dispatch(client, [
        'x',
        'following',
        '--limit',
        '25',
        '--cursor',
        'next',
      ]);
      expect(fake.calls[1].query.toString()).toBe('pageSize=25&pageToken=next');
      expect(fake.calls[1].headers['X-Alva-Api-Key']).toBe('host-key');
      expect(await dispatch(client, ['x', 'status'])).toEqual(xConnection());
      expect(await dispatch(client, ['x', 'posts'])).toEqual(page([xPost()]));
    });
    it.each(
      [
        ['x', 'following', '--limit', '0'],
        ['x', 'posts', '--limit', '101'],
        ['x', 'following', '--limit', '1.5'],
        ['x', 'following', '--user-id', '99'],
        ['x', 'following', '--cursor', ''],
        ['x', 'bookmarks'],
      ].map((args) => ({ args }))
    )('rejects invalid/unsupported argv $args', async ({ args }) => {
      const client = new AlvaClient({ apiKey: 'host-key' });
      const request = vi.spyOn(client, '_v2Request');
      await expect(dispatch(client, args)).rejects.toThrow();
      expect(request).not.toHaveBeenCalled();
    });
    it('reads, searches, adds to and syncs the source pool', async () => {
      const client = new AlvaClient({ apiKey: 'host-key' });
      const entry = {
        id: 'x_account_0a1',
        handle: 'DeItaone',
        name: 'Walter',
        status: 'PENDING',
        fromFollow: false,
        fromManual: true,
        reason: null,
      };
      const fake = fakeV2({
        'GET /me/signal-sources': () => page([entry], 'next'),
        'GET /me/signal-sources/summary': () => ({
          selectedCount: 1,
          pendingCount: 2,
          sync: 'OK',
          syncedAt: null,
        }),
        'GET /me/signal-sources/search': () => ({ candidates: [] }),
        'POST /me/signal-sources': () => entry,
        'POST /me/signal-sources/sync': () => ({ sync: 'QUEUED' }),
      });
      restore = fake.restore;
      expect(
        await dispatch(client, ['x', 'sources', 'list', '--limit', '150'])
      ).toEqual(page([entry], 'next'));
      expect(fake.calls[0].query.toString()).toBe('pageSize=150');
      await dispatch(client, ['x', 'sources', 'summary']);
      await dispatch(client, [
        'x',
        'sources',
        'search',
        '--query',
        '@DeItaone',
      ]);
      expect(fake.calls[2].query.get('q')).toBe('@DeItaone');
      await dispatch(client, ['x', 'sources', 'add', '--handle', 'DeItaone']);
      expect(fake.calls[3].body).toEqual({ handle: 'DeItaone' });
      await dispatch(client, [
        'x',
        'sources',
        'add',
        '--x-account-id',
        'x_account_0a1',
      ]);
      expect(fake.calls[4].body).toEqual({ xAccountId: 'x_account_0a1' });
      expect(await dispatch(client, ['x', 'sources', 'sync'])).toEqual({
        sync: 'QUEUED',
      });
      expect(fake.calls.map((c) => `${c.method} ${c.path}`)).toEqual([
        'GET /me/signal-sources',
        'GET /me/signal-sources/summary',
        'GET /me/signal-sources/search',
        'POST /me/signal-sources',
        'POST /me/signal-sources',
        'POST /me/signal-sources/sync',
      ]);
    });
    it.each(
      [
        ['x', 'sources', 'add'],
        [
          'x',
          'sources',
          'add',
          '--handle',
          'a',
          '--x-account-id',
          'x_account_0a1',
        ],
        ['x', 'sources', 'search'],
        ['x', 'sources', 'list', '--limit', '201'],
        ['x', 'sources', 'remove'],
      ].map((args) => ({ args }))
    )('rejects invalid source pool argv $args', async ({ args }) => {
      const client = new AlvaClient({ apiKey: 'host-key' });
      const request = vi.spyOn(client, '_v2Request');
      await expect(dispatch(client, args)).rejects.toThrow();
      expect(request).not.toHaveBeenCalled();
    });
    it('propagates upstream denial without retrying or returning empty success', async () => {
      const client = new AlvaClient({ apiKey: 'host-key' });
      const fake = fakeV2({
        'GET /me/x-following': () =>
          problem(429, 'RATE_LIMITED', { detail: 'X API rate limit reached' }),
      });
      restore = fake.restore;
      await expect(dispatch(client, ['x', 'following'])).rejects.toThrow(
        'rate limit'
      );
      expect(fake.calls).toHaveLength(1);
    });
  });
}
