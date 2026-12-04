import { afterEach, describe, it, expect, vi } from 'vitest';
import { AlvaClient } from '../../src/client.js';
import { AlvaError } from '../../src/error.js';
import { aSecret, REQUEST_ID } from '../accountV2.js';
import { fakeV2, problem } from '../fakeV2.js';

let restore: (() => void) | undefined;
afterEach(() => restore?.());

function client() {
  return new AlvaClient({ apiKey: 'key', baseUrl: 'https://api.test' });
}

describe('SecretsResource', () => {
  it('create() posts a secret that must not exist and returns the Secret', async () => {
    const fake = fakeV2({ 'POST /me/secrets': () => aSecret() });
    restore = fake.restore;
    expect(
      await client().secrets.create(
        { name: 'KEY', value: 'val' },
        { idempotencyKey: REQUEST_ID }
      )
    ).toEqual(aSecret());
    expect(fake.calls[0].body).toEqual({
      name: 'KEY',
      value: 'val',
      mustExist: false,
    });
    expect(fake.calls[0].headers['Idempotency-Key']).toBe(`"${REQUEST_ID}"`);
  });

  it('update() posts a secret that must exist', async () => {
    const fake = fakeV2({ 'POST /me/secrets': () => aSecret() });
    restore = fake.restore;
    await client().secrets.update({ name: 'KEY', value: 'new' });
    expect(fake.calls[0].body).toEqual({
      name: 'KEY',
      value: 'new',
      mustExist: true,
    });
  });

  it('list() returns one SecretList page', async () => {
    const page = { items: [aSecret()], nextPageToken: 'p2' };
    const fake = fakeV2({ 'GET /me/secrets': () => page });
    restore = fake.restore;
    expect(await client().secrets.list({ pageSize: 1 })).toEqual(page);
    expect(fake.calls[0].query.get('pageSize')).toBe('1');
  });

  it('value() reads one value by Secret ID', async () => {
    const fake = fakeV2({
      'GET /me/secrets/secret_0k1/value': () => ({ value: 'sk-123' }),
    });
    restore = fake.restore;
    expect(await client().secrets.value('secret_0k1')).toEqual({
      value: 'sk-123',
    });
  });

  it('delete() deletes by Secret ID', async () => {
    const fake = fakeV2({ 'DELETE /me/secrets/secret_0k1': () => ({}) });
    restore = fake.restore;
    expect(await client().secrets.delete('secret_0k1')).toEqual({});
  });
});

describe('client.v1.secrets', () => {
  it('get() reads the value from /api/v1 with its 0.x shape', async () => {
    const value = {
      name: 'A/B',
      value: 'v',
      createdAt: '2026-11-01T00:00:00Z',
      updatedAt: '2026-11-01T00:00:00Z',
    };
    const fetch = vi.fn(async (url: string) => {
      void url;
      return Response.json(value);
    });
    vi.stubGlobal('fetch', fetch);
    restore = () => vi.unstubAllGlobals();
    expect(await client().v1.secrets.get({ name: 'A/B' })).toEqual(value);
    expect(fetch.mock.calls[0][0]).toBe(
      'https://api.test/api/v1/secrets/A%2FB'
    );
  });
});

/**
 * B12/F9 of alva-backend docs/changelogs/2026-12-01-agent-key-cutover.md:
 * only an execution reads a value on /api/v2; a session or an API key gets
 * 403 CREDENTIAL_NOT_ACCEPTED there and keeps /api/v1 (a non-goal to remove).
 */
describe('SecretsResource.getByName', () => {
  const v1Value = {
    name: 'KEY',
    value: 'from-v1',
    createdAt: '2026-11-01T00:00:00Z',
    updatedAt: '2026-11-02T00:00:00Z',
  };

  /** Serves /api/v1 beside the fake /api/v2 server; returns the v1 paths called. */
  function withV1(answer: () => Response): string[] {
    const v2Fetch = globalThis.fetch;
    const paths: string[] = [];
    globalThis.fetch = vi.fn(async (input: unknown, init?: RequestInit) => {
      const url = new URL(String(input));
      if (!url.pathname.startsWith('/api/v1/'))
        return v2Fetch(input as string, init);
      paths.push(url.pathname);
      return answer();
    }) as unknown as typeof fetch;
    return paths;
  }

  const listing = () => ({
    items: [aSecret({ id: 'secret_0k0', name: 'OTHER' }), aSecret()],
    nextPageToken: null,
  });

  it('reads the value from /api/v2 under an execution, without /api/v1', async () => {
    const fake = fakeV2({
      'GET /me/secrets': listing,
      'GET /me/secrets/secret_0k1/value': () => ({ value: 'sk-123' }),
    });
    restore = fake.restore;
    const v1 = withV1(() => Response.json(v1Value));
    expect(await client().secrets.getByName('KEY')).toEqual({
      ...aSecret(),
      value: 'sk-123',
    });
    expect(fake.calls.map((c) => `${c.method} ${c.path}`)).toEqual([
      'GET /me/secrets',
      'GET /me/secrets/secret_0k1/value',
    ]);
    expect(v1).toEqual([]);
  });

  it('finds the name on a later page', async () => {
    const fake = fakeV2({
      'GET /me/secrets': [
        () => ({
          items: [aSecret({ id: 'secret_0k0', name: 'A' })],
          nextPageToken: 'p2',
        }),
        () => ({ items: [aSecret()], nextPageToken: null }),
      ],
      'GET /me/secrets/secret_0k1/value': () => ({ value: 'sk-123' }),
    });
    restore = fake.restore;
    expect((await client().secrets.getByName('KEY')).value).toBe('sk-123');
    expect(fake.calls[1].query.get('pageToken')).toBe('p2');
  });

  it('falls back to /api/v1 only for 403 CREDENTIAL_NOT_ACCEPTED (an API key)', async () => {
    const fake = fakeV2({
      'GET /me/secrets': listing,
      'GET /me/secrets/secret_0k1/value': () =>
        problem(403, 'CREDENTIAL_NOT_ACCEPTED'),
    });
    restore = fake.restore;
    const v1 = withV1(() => Response.json(v1Value));
    expect(await client().secrets.getByName('KEY')).toEqual({
      ...aSecret(),
      value: 'from-v1',
    });
    expect(v1).toEqual(['/api/v1/secrets/KEY']);
  });

  it.each([
    ['a reserved or unknown name', 404, 'NOT_FOUND'],
    ['a group-guest execution', 403, 'INSUFFICIENT_PERMISSION'],
    ['a revoked token', 401, 'UNAUTHENTICATED'],
    ['a server error', 500, 'INTERNAL'],
  ])('does not fall back on %s (%i %s)', async (_, status, code) => {
    const fake = fakeV2({
      'GET /me/secrets': listing,
      'GET /me/secrets/secret_0k1/value': () => problem(status, code),
    });
    restore = fake.restore;
    const v1 = withV1(() => Response.json(v1Value));
    await expect(client().secrets.getByName('KEY')).rejects.toMatchObject({
      code,
      status,
    });
    expect(v1).toEqual([]);
  });

  it('does not fall back in keyless mode, where the route strips keys and v1 always refuses', async () => {
    const fake = fakeV2({
      'GET /me/secrets': listing,
      'GET /me/secrets/secret_0k1/value': () =>
        problem(403, 'CREDENTIAL_NOT_ACCEPTED'),
    });
    restore = fake.restore;
    const v1 = withV1(() => Response.json(v1Value));
    const brokered = new AlvaClient({ baseUrl: 'http://127.0.0.1:4318' });
    const legacy = vi.spyOn(brokered.v1.secrets, 'get');
    await expect(brokered.secrets.getByName('KEY')).rejects.toMatchObject({
      code: 'CREDENTIAL_NOT_ACCEPTED',
      status: 403,
    });
    expect(legacy).not.toHaveBeenCalled();
    expect(v1).toEqual([]);
    expect(fake.calls.map((c) => Object.keys(c.headers))).not.toContainEqual(
      expect.arrayContaining(['X-Alva-Api-Key'])
    );
  });

  it('reads the value on /api/v2 in keyless mode', async () => {
    const fake = fakeV2({
      'GET /me/secrets': listing,
      'GET /me/secrets/secret_0k1/value': () => ({ value: 'sk-run' }),
    });
    restore = fake.restore;
    const brokered = new AlvaClient({ baseUrl: 'http://127.0.0.1:4318' });
    expect(await brokered.secrets.getByName('KEY')).toEqual({
      ...aSecret(),
      value: 'sk-run',
    });
  });

  it.each([
    [
      'API_KEY_SCOPE_DENIED',
      403,
      () =>
        Response.json(
          { error: { code: 'API_KEY_SCOPE_DENIED', message: 'scope' } },
          { status: 403 }
        ),
    ],
    [
      'NOT_FOUND',
      404,
      () =>
        Response.json(
          { error: { code: 'NOT_FOUND', message: 'gone' } },
          { status: 404 }
        ),
    ],
    ['UNKNOWN', 500, () => new Response('upstream', { status: 500 })],
  ])(
    'throws the /api/v1 error (%s %i) with the /api/v2 refusal as its cause',
    async (code, status, answer) => {
      const fake = fakeV2({
        'GET /me/secrets': listing,
        'GET /me/secrets/secret_0k1/value': () =>
          problem(403, 'CREDENTIAL_NOT_ACCEPTED'),
      });
      restore = fake.restore;
      const v1 = withV1(answer);
      const error = await client()
        .secrets.getByName('KEY')
        .catch((e: unknown) => e);
      expect(error).toBeInstanceOf(AlvaError);
      expect(error).toMatchObject({ code, status });
      expect((error as Error).cause).toMatchObject({
        code: 'CREDENTIAL_NOT_ACCEPTED',
        status: 403,
      });
      expect(v1).toEqual(['/api/v1/secrets/KEY']);
    }
  );

  it('is NOT_FOUND for a name the list lacks, without reading a value', async () => {
    const fake = fakeV2({ 'GET /me/secrets': listing });
    restore = fake.restore;
    const v1 = withV1(() => Response.json(v1Value));
    const error = await client()
      .secrets.getByName('MISSING')
      .catch((e: unknown) => e);
    expect(error).toBeInstanceOf(AlvaError);
    expect(error).toMatchObject({ code: 'NOT_FOUND', status: 404 });
    expect(fake.calls).toHaveLength(1);
    expect(v1).toEqual([]);
  });
});
