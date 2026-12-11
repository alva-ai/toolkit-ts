import { describe, it, expect, vi, afterEach } from 'vitest';
import { AlvaClient } from '../src/client.js';
import { AlvaError } from '../src/error.js';
import { V1Resources } from '../src/v1/index.js';

// Helper to create a mock fetch
function mockFetch(response: {
  ok?: boolean;
  status?: number;
  headers?: Record<string, string>;
  body?: unknown;
  throwError?: Error;
}): ReturnType<typeof vi.fn> {
  const { ok = true, status = 200, headers = {}, body, throwError } = response;
  const fn = vi.fn();
  if (throwError) {
    fn.mockRejectedValue(throwError);
  } else {
    const headerMap = new Map(Object.entries(headers));
    fn.mockResolvedValue({
      ok,
      status,
      headers: {
        get: (key: string) => headerMap.get(key.toLowerCase()) ?? null,
      },
      json: () => Promise.resolve(body),
      text: () =>
        Promise.resolve(typeof body === 'string' ? body : JSON.stringify(body)),
      arrayBuffer: () => Promise.resolve(new ArrayBuffer(8)),
    });
  }
  return fn;
}

describe('AlvaClient', () => {
  const originalFetch = globalThis.fetch;

  afterEach(() => {
    globalThis.fetch = originalFetch;
  });

  describe('constructor', () => {
    it('sets default base URL', () => {
      const client = new AlvaClient({});
      expect(client.baseUrl).toBe('https://api-llm.prd.alva.ai');
    });

    it('uses custom base URL', () => {
      const client = new AlvaClient({ baseUrl: 'http://localhost:8080' });
      expect(client.baseUrl).toBe('http://localhost:8080');
    });

    it('stores apiKey', () => {
      const client = new AlvaClient({ apiKey: 'test-key' });
      expect(client.apiKey).toBe('test-key');
    });

    it('arraysBaseUrl defaults to https://data-tools.prd.space.id', () => {
      const client = new AlvaClient({ apiKey: 'k' });
      expect(client.arraysBaseUrl).toBe('https://data-tools.prd.space.id');
    });

    it('arraysBaseUrl uses config value when provided', () => {
      const client = new AlvaClient({
        apiKey: 'k',
        arraysBaseUrl: 'https://custom.example',
      });
      expect(client.arraysBaseUrl).toBe('https://custom.example');
    });
  });

  describe('requests without a body', () => {
    // The jagent runtime's fetch sends no Content-Length for an empty body,
    // and the load balancer answers 411 Length Required.
    it.each(['POST', 'PUT', 'PATCH'])(
      'sends %s with an empty body and Content-Length: 0',
      async (method) => {
        const fetch = mockFetch({ body: { ok: true } });
        globalThis.fetch = fetch;
        const client = new AlvaClient({ apiKey: 'k' });

        await client._request(method, '/api/v1/deploy/cronjob/5/pause');

        const [, init] = fetch.mock.calls[0];
        expect(init.body).toBe('');
        expect(init.headers['Content-Length']).toBe('0');
      }
    );

    it('sends an /api/v2 POST without a body with Content-Length: 0', async () => {
      const fetch = mockFetch({ body: { ok: true } });
      globalThis.fetch = fetch;
      const client = new AlvaClient({ apiKey: 'k' });

      // Only the request matters here; the mock's reply is not a v2 problem.
      await client
        ._v2Request('POST', '/cronjobs/cronjob_1/pause')
        .catch(() => undefined);

      const [, init] = fetch.mock.calls[0];
      expect(init.body).toBe('');
      expect(init.headers['Content-Length']).toBe('0');
    });

    it.each(['GET', 'DELETE'])('sends no body on %s', async (method) => {
      const fetch = mockFetch({ body: { ok: true } });
      globalThis.fetch = fetch;
      const client = new AlvaClient({ apiKey: 'k' });

      await client._request(method, '/api/v1/deploy/cronjob/5');

      expect(fetch.mock.calls[0][1].body).toBeUndefined();
      expect(fetch.mock.calls[0][1].headers['Content-Length']).toBeUndefined();
    });

    it('keeps a JSON body as it is', async () => {
      const fetch = mockFetch({ body: { ok: true } });
      globalThis.fetch = fetch;
      const client = new AlvaClient({ apiKey: 'k' });

      await client._request('POST', '/api/v1/deploy/cronjob', {
        body: { name: 'j' },
      });

      expect(fetch.mock.calls[0][1].body).toBe('{"name":"j"}');
      expect(fetch.mock.calls[0][1].headers['Content-Length']).toBeUndefined();
    });
  });

  describe('_request', () => {
    it('sends GET with query params', async () => {
      const fetch = mockFetch({ body: { id: 1 } });
      globalThis.fetch = fetch;
      const client = new AlvaClient({});

      await client._request('GET', '/api/v1/me');

      expect(fetch).toHaveBeenCalledTimes(1);
      const [url] = fetch.mock.calls[0];
      expect(url).toBe('https://api-llm.prd.alva.ai/api/v1/me');
    });

    it('sends GET with query params appended', async () => {
      const fetch = mockFetch({ body: {} });
      globalThis.fetch = fetch;
      const client = new AlvaClient({});

      await client._request('GET', '/api/v1/fs/read', {
        query: { path: '~/data/f.json', size: 100 },
      });

      const [url] = fetch.mock.calls[0];
      expect(url).toContain('path=%7E%2Fdata%2Ff.json');
      expect(url).toContain('size=100');
    });

    it('sends POST with JSON body', async () => {
      const fetch = mockFetch({ body: { result: 'ok' } });
      globalThis.fetch = fetch;
      const client = new AlvaClient({});

      await client._request('POST', '/api/v1/run', {
        body: { code: '1+1' },
      });

      const [, init] = fetch.mock.calls[0];
      expect(init.method).toBe('POST');
      expect(init.headers['Content-Type']).toBe('application/json');
      expect(JSON.parse(init.body)).toEqual({ code: '1+1' });
    });

    it('sends POST with raw JSON body', async () => {
      const fetch = mockFetch({ body: { result: 'ok' } });
      globalThis.fetch = fetch;
      const client = new AlvaClient({});
      const body =
        '{"session_id":2047213140224270336,"target_type":"feed","target_id":8169}';

      await client._request('POST', '/api/v1/channel/group-subscriptions', {
        jsonBody: body,
      });

      const [, init] = fetch.mock.calls[0];
      expect(init.method).toBe('POST');
      expect(init.headers['Content-Type']).toBe('application/json');
      expect(init.body).toBe(body);
    });

    it('sends POST with rawBody as octet-stream', async () => {
      const fetch = mockFetch({ body: { bytes_written: 3 } });
      globalThis.fetch = fetch;
      const client = new AlvaClient({ apiKey: 'key' });

      const data = new Uint8Array([1, 2, 3]);
      await client._request('POST', '/api/v1/fs/write', {
        query: { path: '~/f' },
        rawBody: data,
      });

      const [url, init] = fetch.mock.calls[0];
      expect(url).toContain('path=%7E%2Ff');
      expect(init.method).toBe('POST');
      expect(init.headers['Content-Type']).toBe('application/octet-stream');
      expect(init.body).toBe(data);
    });

    it('adds X-Alva-Api-Key header when apiKey is set', async () => {
      const fetch = mockFetch({ body: {} });
      globalThis.fetch = fetch;
      const client = new AlvaClient({ apiKey: 'my-key' });

      await client._request('GET', '/api/v1/me');

      const [, init] = fetch.mock.calls[0];
      expect(init.headers['X-Alva-Api-Key']).toBe('my-key');
    });

    it('adds pbsv Authorization headers when pbsvToken is set', async () => {
      const fetch = mockFetch({ body: {} });
      globalThis.fetch = fetch;
      const client = new AlvaClient({ pbsvToken: 'pbsv.jwt' });

      await client._request('GET', '/api/v1/playbook/42');

      const [, init] = fetch.mock.calls[0];
      expect(init.headers.Authorization).toBe('Bearer pbsv.jwt');
      expect(init.headers['X-Pbsv']).toBe('1');
      expect(init.headers['x-Playbook-Viewer']).toBeUndefined();
      expect(init.headers['X-Alva-Api-Key']).toBeUndefined();
    });

    it('prefers pbsvToken over apiKey when both are set', async () => {
      const fetch = mockFetch({ body: {} });
      globalThis.fetch = fetch;
      const client = new AlvaClient({
        apiKey: 'my-key',
        pbsvToken: 'pbsv.jwt',
      });

      await client._request('GET', '/api/v1/playbook/42/feed');

      const [, init] = fetch.mock.calls[0];
      expect(init.headers.Authorization).toBe('Bearer pbsv.jwt');
      expect(init.headers['X-Pbsv']).toBe('1');
      expect(init.headers['X-Alva-Api-Key']).toBeUndefined();
    });

    it('omits auth header when apiKey is absent', async () => {
      const fetch = mockFetch({ body: {} });
      globalThis.fetch = fetch;
      const client = new AlvaClient({});

      await client._request('GET', '/api/v1/fs/read', {
        query: { path: '/alva/home/alice/data.json' },
      });

      const [, init] = fetch.mock.calls[0];
      expect(init.headers['X-Alva-Api-Key']).toBeUndefined();
    });

    it('parses JSON response', async () => {
      const fetch = mockFetch({
        body: { id: 42, username: 'alice' },
        headers: { 'content-type': 'application/json' },
      });
      globalThis.fetch = fetch;
      const client = new AlvaClient({});

      const result = await client._request('GET', '/api/v1/me');
      expect(result).toEqual({ id: 42, username: 'alice' });
    });

    it('returns ArrayBuffer for binary response', async () => {
      const fetch = mockFetch({
        headers: { 'content-type': 'application/octet-stream' },
      });
      globalThis.fetch = fetch;
      const client = new AlvaClient({});

      const result = await client._request('GET', '/api/v1/fs/read');
      expect(result).toBeInstanceOf(ArrayBuffer);
    });

    it('decodes text/plain fs.read response as text', async () => {
      const text = 'Hello, Alva!';
      const bytes = new TextEncoder().encode(text).buffer;
      globalThis.fetch = vi.fn().mockResolvedValue({
        ok: true,
        status: 200,
        headers: { get: () => 'text/plain; charset=utf-8' },
        arrayBuffer: () => Promise.resolve(bytes),
      });
      const client = new AlvaClient({});

      const result = await client.v1.fs.read({ path: '~/hello.txt' });

      expect(result).toBe(text);
    });

    it('keeps fs.read invalid UTF-8 bytes as ArrayBuffer', async () => {
      const bytes = new Uint8Array([0xff, 0xfe, 0xfd]).buffer;
      globalThis.fetch = vi.fn().mockResolvedValue({
        ok: true,
        status: 200,
        headers: { get: () => 'application/octet-stream' },
        arrayBuffer: () => Promise.resolve(bytes),
      });
      const client = new AlvaClient({});

      const result = await client.v1.fs.read({ path: '~/image.bin' });

      expect(result).toBe(bytes);
    });

    it('returns ArrayBuffer for image/png response', async () => {
      const fetch = mockFetch({
        headers: { 'content-type': 'image/png' },
      });
      globalThis.fetch = fetch;
      const client = new AlvaClient({});

      const result = await client._request('GET', '/api/v1/fs/read');
      expect(result).toBeInstanceOf(ArrayBuffer);
    });

    it('parses application/graphql-response+json and case variants as JSON', async () => {
      for (const ct of [
        'application/graphql-response+json; charset=utf-8',
        'Application/JSON',
      ]) {
        const fetch = mockFetch({
          body: { data: { ok: true } },
          headers: { 'content-type': ct },
        });
        globalThis.fetch = fetch;
        const client = new AlvaClient({});

        const result = await client._request('POST', '/query');
        expect(result).toEqual({ data: { ok: true } });
      }
    });

    it('returns ArrayBuffer for application/pdf response', async () => {
      const bytes = new TextEncoder().encode('%PDF-1.7\n%âãÏÓ').buffer;
      globalThis.fetch = vi.fn().mockResolvedValue({
        ok: true,
        status: 200,
        headers: { get: () => 'application/pdf' },
        arrayBuffer: () => Promise.resolve(bytes),
        json: () => Promise.reject(new Error('not json')),
      });
      const client = new AlvaClient({});

      const result = await client._request('GET', '/api/v1/fs/read');
      expect(result).toBeInstanceOf(ArrayBuffer);
    });

    it('wraps network error as AlvaError', async () => {
      const cause = new Error('Headers Timeout Error') as Error & {
        code?: string;
      };
      cause.code = 'UND_ERR_HEADERS_TIMEOUT';
      const err = new TypeError('fetch failed') as TypeError & {
        cause?: unknown;
      };
      err.cause = cause;
      const fetch = mockFetch({ throwError: err });
      globalThis.fetch = fetch;
      const client = new AlvaClient({});

      await expect(client._request('GET', '/api/v1/me')).rejects.toThrow(
        AlvaError
      );
      try {
        await client._request('GET', '/api/v1/me');
      } catch (e) {
        expect(e).toBeInstanceOf(AlvaError);
        expect((e as AlvaError).code).toBe('NETWORK_ERROR');
        expect((e as AlvaError).message).toContain('UND_ERR_HEADERS_TIMEOUT');
        expect((e as AlvaError).details).toMatchObject({
          method: 'GET',
          path: '/api/v1/me',
          cause: { code: 'UND_ERR_HEADERS_TIMEOUT' },
        });
      }
    });

    it('passes AbortSignal and reports NETWORK_TIMEOUT after timeoutMs', async () => {
      vi.useFakeTimers();
      const fetch = vi.fn((_url: string, init: RequestInit) => {
        return new Promise((_resolve, reject) => {
          init.signal?.addEventListener('abort', () => {
            reject(init.signal?.reason ?? new Error('aborted'));
          });
        });
      });
      globalThis.fetch = fetch;
      const client = new AlvaClient({});

      const request = expect(
        client._request('GET', '/api/v1/me', { timeoutMs: 50 })
      ).rejects.toMatchObject({
        code: 'NETWORK_TIMEOUT',
        status: 0,
        details: { method: 'GET', path: '/api/v1/me', timeout_ms: 50 },
      });
      await vi.advanceTimersByTimeAsync(50);
      await request;
      expect(fetch).toHaveBeenCalledTimes(1);
      const [, init] = fetch.mock.calls[0] as [string, RequestInit];
      expect(init.signal).toBeInstanceOf(AbortSignal);
      expect((init as RequestInit & { timeout?: number }).timeout).toBe(50);
      vi.useRealTimers();
    });

    it('passes client AbortSignal to fetch', async () => {
      const controller = new AbortController();
      const fetch = mockFetch({ body: { id: 1 } });
      globalThis.fetch = fetch;
      const client = new AlvaClient({ signal: controller.signal });

      await client._request('GET', '/api/v1/me');

      const [, init] = fetch.mock.calls[0];
      expect(init.signal).toBe(controller.signal);
    });

    it('rejects before fetch when the client AbortSignal is already aborted', async () => {
      const controller = new AbortController();
      controller.abort();
      const fetch = mockFetch({ body: { id: 1 } });
      globalThis.fetch = fetch;
      const client = new AlvaClient({ signal: controller.signal });

      await expect(client._request('GET', '/api/v1/me')).rejects.toMatchObject({
        code: 'NETWORK_ABORTED',
      });
      expect(fetch).not.toHaveBeenCalled();
    });

    it('parses API error envelope', async () => {
      const fetch = mockFetch({
        ok: false,
        status: 404,
        headers: { 'content-type': 'application/json' },
        body: { error: { code: 'NOT_FOUND', message: 'File not found' } },
      });
      globalThis.fetch = fetch;
      const client = new AlvaClient({ apiKey: 'key' });

      try {
        await client._request('GET', '/api/v1/fs/stat');
        expect.fail('Should have thrown');
      } catch (e) {
        expect(e).toBeInstanceOf(AlvaError);
        expect((e as AlvaError).code).toBe('NOT_FOUND');
        expect((e as AlvaError).message).toBe('File not found');
        expect((e as AlvaError).status).toBe(404);
      }
    });

    it('handles non-JSON error response', async () => {
      const fetch = vi.fn().mockResolvedValue({
        ok: false,
        status: 502,
        headers: {
          get: (key: string) =>
            key.toLowerCase() === 'content-type' ? 'text/html' : null,
        },
        text: () => Promise.resolve('<html>Bad Gateway</html>'),
        json: () => Promise.reject(new Error('not json')),
        arrayBuffer: () => Promise.resolve(new ArrayBuffer(0)),
      });
      globalThis.fetch = fetch;
      const client = new AlvaClient({ apiKey: 'key' });

      try {
        await client._request('GET', '/api/v1/me');
        expect.fail('Should have thrown');
      } catch (e) {
        expect(e).toBeInstanceOf(AlvaError);
        expect((e as AlvaError).code).toBe('UNKNOWN');
        expect((e as AlvaError).status).toBe(502);
      }
    });

    it('handles JSON error without error envelope', async () => {
      const fetch = vi.fn().mockResolvedValue({
        ok: false,
        status: 400,
        headers: {
          get: (key: string) =>
            key.toLowerCase() === 'content-type' ? 'application/json' : null,
        },
        text: () => Promise.resolve('{"message":"bad request"}'),
        json: () => Promise.resolve({ message: 'bad request' }),
        arrayBuffer: () => Promise.resolve(new ArrayBuffer(0)),
      });
      globalThis.fetch = fetch;
      const client = new AlvaClient({ apiKey: 'key' });

      try {
        await client._request('POST', '/api/v1/run');
        expect.fail('Should have thrown');
      } catch (e) {
        expect(e).toBeInstanceOf(AlvaError);
        expect((e as AlvaError).code).toBe('UNKNOWN');
        expect((e as AlvaError).status).toBe(400);
        expect((e as AlvaError).message).toContain('bad request');
      }
    });

    it('handles synchronous response.text for API errors', async () => {
      const fetch = vi.fn().mockResolvedValue({
        ok: false,
        status: 400,
        headers: {
          get: (key: string) =>
            key.toLowerCase() === 'content-type' ? 'application/json' : null,
        },
        text: () => '{"error":{"code":"BAD_REQUEST","message":"sync body"}}',
        json: () => Promise.resolve({ error: { code: 'BAD_REQUEST' } }),
        arrayBuffer: () => Promise.resolve(new ArrayBuffer(0)),
      });
      globalThis.fetch = fetch;
      const client = new AlvaClient({ apiKey: 'key' });

      await expect(
        client._request('POST', '/api/v1/run')
      ).rejects.toMatchObject({
        code: 'BAD_REQUEST',
        message: 'sync body',
        status: 400,
      });
    });

    it('_request sends to override baseUrl when options.baseUrl is set', async () => {
      const fetch = mockFetch({ body: {} });
      globalThis.fetch = fetch;
      const client = new AlvaClient({ apiKey: 'k' });

      await client._request('GET', '/v1/skills', {
        baseUrl: 'https://data-tools.prd.space.id',
      });

      const [url] = fetch.mock.calls[0];
      expect(url).toBe('https://data-tools.prd.space.id/v1/skills');
    });

    it('_request does not send X-Alva-Api-Key when noAuth is true', async () => {
      const fetch = mockFetch({ body: {} });
      globalThis.fetch = fetch;
      const client = new AlvaClient({ apiKey: 'my-key' });

      await client._request('GET', '/v1/skills', { noAuth: true });

      const [, init] = fetch.mock.calls[0];
      expect(init.headers['X-Alva-Api-Key']).toBeUndefined();
    });

    it('_request does not send x-Playbook-Viewer when noAuth is true', async () => {
      const fetch = mockFetch({ body: {} });
      globalThis.fetch = fetch;
      const client = new AlvaClient({ viewer_token: 'vtok' });

      await client._request('GET', '/v1/skills', { noAuth: true });

      const [, init] = fetch.mock.calls[0];
      expect(init.headers['x-Playbook-Viewer']).toBeUndefined();
    });

    it('_request still sends X-Alva-Api-Key by default (no noAuth)', async () => {
      const fetch = mockFetch({ body: {} });
      globalThis.fetch = fetch;
      const client = new AlvaClient({ apiKey: 'my-key' });

      await client._request('GET', '/api/v1/me');

      const [, init] = fetch.mock.calls[0];
      expect(init.headers['X-Alva-Api-Key']).toBe('my-key');
    });

    it('_request honors both baseUrl and noAuth together', async () => {
      const fetch = mockFetch({ body: {} });
      globalThis.fetch = fetch;
      const client = new AlvaClient({ apiKey: 'my-key' });

      await client._request('GET', '/v1/skills', {
        baseUrl: 'https://data-tools.prd.space.id',
        noAuth: true,
      });

      const [url, init] = fetch.mock.calls[0];
      expect(url).toBe('https://data-tools.prd.space.id/v1/skills');
      expect(init.headers['X-Alva-Api-Key']).toBeUndefined();
      expect(init.headers['x-Playbook-Viewer']).toBeUndefined();
    });

    it('attaches X-Alva-GA-Client-ID when config.gaClientId set', async () => {
      const fetch = mockFetch({ body: {} });
      globalThis.fetch = fetch;
      const client = new AlvaClient({ apiKey: 'ak', gaClientId: 'cid-1.2' });

      await client._request('GET', '/test');

      const [, init] = fetch.mock.calls[0];
      expect(init.headers['X-Alva-GA-Client-ID']).toBe('cid-1.2');
    });

    it('attaches X-Alva-GA-Session-ID when config.gaSessionId set', async () => {
      const fetch = mockFetch({ body: {} });
      globalThis.fetch = fetch;
      const client = new AlvaClient({ apiKey: 'ak', gaSessionId: 'sid-1' });

      await client._request('GET', '/test');

      const [, init] = fetch.mock.calls[0];
      expect(init.headers['X-Alva-GA-Session-ID']).toBe('sid-1');
    });

    it('attaches X-Alva-UTM-Params verbatim when config.utmParams set', async () => {
      const fetch = mockFetch({ body: {} });
      globalThis.fetch = fetch;
      const client = new AlvaClient({
        apiKey: 'ak',
        utmParams: '{"utm_source":"x"}',
      });

      await client._request('GET', '/test');

      const [, init] = fetch.mock.calls[0];
      expect(init.headers['X-Alva-UTM-Params']).toBe('{"utm_source":"x"}');
    });

    it('omits all GA headers when config fields absent', async () => {
      const fetch = mockFetch({ body: {} });
      globalThis.fetch = fetch;
      const client = new AlvaClient({ apiKey: 'ak' });

      await client._request('GET', '/test');

      const [, init] = fetch.mock.calls[0];
      expect(init.headers['X-Alva-GA-Client-ID']).toBeUndefined();
      expect(init.headers['X-Alva-GA-Session-ID']).toBeUndefined();
      expect(init.headers['X-Alva-UTM-Params']).toBeUndefined();
    });

    it('omits undefined query params', async () => {
      const fetch = mockFetch({ body: {} });
      globalThis.fetch = fetch;
      const client = new AlvaClient({});

      await client._request('GET', '/api/v1/fs/read', {
        query: { path: '~/f', offset: undefined, size: undefined },
      });

      const [url] = fetch.mock.calls[0];
      expect(url).not.toContain('offset');
      expect(url).not.toContain('size');
    });
  });

  describe('_requireAuth', () => {
    it('throws AlvaError when apiKey is absent', () => {
      const client = new AlvaClient({});
      expect(() => client._requireAuth()).toThrow(AlvaError);
      try {
        client._requireAuth();
      } catch (e) {
        expect((e as AlvaError).code).toBe('UNAUTHENTICATED');
      }
    });

    it('does not throw when apiKey is present', () => {
      const client = new AlvaClient({ apiKey: 'key' });
      expect(() => client._requireAuth()).not.toThrow();
    });
  });

  // Keyless mode (alva-backend 2026-12-01-agent-key-cutover.md, D4 revised):
  // a sandbox run's loopback route attaches the run's execution token, so a
  // client without a key that points at it is authenticated by the route.
  describe('keyless mode', () => {
    const route = 'http://127.0.0.1:4318/0b5e7a3c-route';

    it.each([
      route,
      'http://localhost:4318/0b5e7a3c-route',
      'http://LOCALHOST:4318',
    ])('treats %s without a credential as brokered', (baseUrl) => {
      const client = new AlvaClient({ baseUrl });
      expect(client.brokered).toBe(true);
      expect(() => client._requireAuth()).not.toThrow();
    });

    it.each([
      'https://api-llm.prd.alva.ai',
      'http://127.0.0.2:4318',
      'http://localhost.evil.example',
      'http://[::1]:4318',
      'not a url',
    ])('keeps the missing-credential error on %s', (baseUrl) => {
      const client = new AlvaClient({ baseUrl });
      expect(client.brokered).toBe(false);
      expect(() => client._requireAuth()).toThrow(
        expect.objectContaining({ code: 'UNAUTHENTICATED', status: 401 })
      );
    });

    it('keeps the error without a base URL (the production default)', () => {
      expect(() => new AlvaClient({})._requireAuth()).toThrow(
        expect.objectContaining({ code: 'UNAUTHENTICATED' })
      );
    });

    it('is off when a credential is configured', () => {
      expect(new AlvaClient({ baseUrl: route, apiKey: 'k' }).brokered).toBe(
        false
      );
      expect(
        new AlvaClient({ baseUrl: route, viewer_token: 'v' }).brokered
      ).toBe(false);
      expect(new AlvaClient({ baseUrl: route, pbsvToken: 'p' }).brokered).toBe(
        false
      );
    });

    it('sends no credential header to the route', async () => {
      const fetch = vi.fn(async () => Response.json({ id: 'user_01' }));
      globalThis.fetch = fetch as unknown as typeof globalThis.fetch;
      const client = new AlvaClient({ baseUrl: route });
      await client._v2Request('GET', '/me');
      await client._request('GET', '/api/v1/me');
      const calls = fetch.mock.calls as unknown as [string, RequestInit][];
      expect(calls.map(([url]) => url)).toEqual([
        `${route}/api/v2/me`,
        `${route}/api/v1/me`,
      ]);
      for (const [, init] of calls) {
        const names = Object.keys(init.headers as Record<string, string>).map(
          (name) => name.toLowerCase()
        );
        expect(names).not.toContain('x-alva-api-key');
        expect(names).not.toContain('authorization');
        expect(names).not.toContain('x-playbook-viewer');
      }
    });
  });

  describe('webOrigin', () => {
    it('is the configured origin when it is an allowed https origin', () => {
      for (const [webOrigin, expected] of [
        ['https://stg.alva.ai/', 'https://stg.alva.ai'],
        [' https://alva.ai ', 'https://alva.ai'],
        ['https://stg.alva.xyz', 'https://stg.alva.xyz'],
      ]) {
        expect(
          new AlvaClient({ baseUrl: 'http://127.0.0.1:4318/route', webOrigin })
            .webOrigin
        ).toBe(expected);
      }
    });

    it.each([
      '',
      '  ',
      'stg.alva.ai',
      'http://stg.alva.ai',
      'https://evil.example',
      'https://stg.alva.ai:8443',
      'https://u:p@stg.alva.ai',
      'https://stg.alva.ai/path',
      'https://stg.alva.ai/?q=1',
      'https://stg.alva.ai/#x',
      'javascript:alert(1)',
    ])('ignores %j and derives the origin from the base URL', (webOrigin) => {
      expect(
        new AlvaClient({ baseUrl: 'https://api-llm.stg.alva.ai', webOrigin })
          .webOrigin
      ).toBe('https://stg.alva.ai');
    });

    it('is derived from the base URL without one', () => {
      expect(
        new AlvaClient({ baseUrl: 'https://api-llm.stg.alva.ai' }).webOrigin
      ).toBe('https://stg.alva.ai');
      expect(new AlvaClient({}).webOrigin).toBe('https://alva.ai');
    });
  });

  describe('v1', () => {
    it('is one V1Resources per client', () => {
      const client = new AlvaClient({ apiKey: 'key' });
      expect(client.v1).toBeInstanceOf(V1Resources);
      expect(client.v1).toBe(client.v1);
      expect(new AlvaClient({}).v1).not.toBe(client.v1);
    });
  });

  describe('AlvaError', () => {
    it('is instanceof Error', () => {
      const err = new AlvaError('NOT_FOUND', 'not found', 404);
      expect(err).toBeInstanceOf(Error);
      expect(err).toBeInstanceOf(AlvaError);
      expect(err.code).toBe('NOT_FOUND');
      expect(err.message).toBe('not found');
      expect(err.status).toBe(404);
      expect(err.name).toBe('AlvaError');
    });
  });
});
