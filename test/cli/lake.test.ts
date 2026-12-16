import { afterEach, describe, expect, it } from 'vitest';
import { AlvaClient } from '../../src/client.js';
import { dispatchCli } from '../../src/cli/dispatch.js';
import { dispatch as embedded } from '../../src/cli/embeddedDispatch.js';
import { parseRecords } from '../../src/cli/lake.js';
import { fakeV2, problem } from '../fakeV2.js';

let restore = () => {};
afterEach(() => restore());

function client(): AlvaClient {
  return new AlvaClient({ apiKey: 'key', baseUrl: 'https://api.test' });
}

const at = '2026-12-15T01:02:03.000Z';

function dataset(name = 'coreweave-news') {
  return {
    id: 'dataset_0hk',
    name,
    path: `/alva/home/u/lake/${name}`,
    description: 'IR news',
    tags: ['news'],
    mode: 'UPSERT',
    keyFields: ['url'],
    timeField: 'published',
    entityFields: ['tickers'],
    records: 3,
    keyedRecords: 3,
    storedBytes: 900,
    pendingRecords: 1,
    firstRecordAt: at,
    lastRecordAt: at,
    lastWriteAt: at,
    createdAt: at,
    topEntities: [{ value: 'CRWV', count: 3 }],
    topTags: [],
    topSources: [],
  };
}

function record(key: string) {
  return {
    id: 'dataset_record_0abc',
    datasetName: 'coreweave-news',
    key,
    eventAt: at,
    entities: ['CRWV'],
    tags: [],
    source: {
      kind: 'web',
      url: 'https://ir.example/1',
      collector: '',
      run: '',
    },
    dataJson: '{"title":"t"}',
    text: 'body',
    textTruncated: false,
    object: null,
    ingestedAt: at,
  };
}

const written = {
  datasetName: 'coreweave-news',
  created: 1,
  updated: 0,
  skipped: 1,
  rejected: 0,
  results: [
    { key: 'u1', status: 'CREATED', error: null },
    { key: 'u2', status: 'SKIPPED', error: null },
  ],
};

describe('parseRecords', () => {
  it('reads arrays, objects and JSON Lines, turning data into dataJson', () => {
    expect(
      parseRecords('[{"key":"a","data":{"x":1}}]', 'records write')
    ).toEqual([{ key: 'a', dataJson: '{"x":1}' }]);
    expect(parseRecords('{"dataJson":"{}"}', 'records write')).toEqual([
      { dataJson: '{}' },
    ]);
    expect(parseRecords('{"key":"a"}\n{"key":"b"}\n', 'records write')).toEqual(
      [{ key: 'a' }, { key: 'b' }]
    );
    expect(() => parseRecords('[1]', 'records write')).toThrow(
      /not a JSON object/
    );
    expect(() =>
      parseRecords('{"data":{},"dataJson":"{}"}', 'records write')
    ).toThrow(/both data and dataJson/);
    expect(() => parseRecords('nope', 'records write')).toThrow(/JSON Lines/);
  });
});

for (const [name, dispatch] of [
  ['terminal', dispatchCli],
  ['embedded', embedded],
] as const) {
  describe(`lake ${name} commands`, () => {
    it('creates, lists and deletes datasets', async () => {
      const fake = fakeV2({
        'POST /me/datasets': () => dataset(),
        'GET /me/datasets': () => ({ items: [dataset()], nextPageToken: null }),
        'DELETE /me/datasets/coreweave-news': () => ({}),
      });
      restore = fake.restore;
      await expect(
        dispatch(client(), [
          'lake',
          'datasets',
          'create',
          '--dataset',
          'coreweave-news',
          '--key-fields',
          'url',
          '--time-field',
          'published',
          '--entity-fields',
          'tickers',
          '--tags',
          'news,ir',
          '--mode',
          'upsert',
        ])
      ).resolves.toEqual(dataset());
      expect(fake.calls[0].body).toEqual({
        name: 'coreweave-news',
        keyFields: ['url'],
        timeField: 'published',
        entityFields: ['tickers'],
        tags: ['news', 'ir'],
        mode: 'UPSERT',
      });
      await dispatch(client(), [
        'lake',
        'datasets',
        'list',
        '--page-size',
        '10',
      ]);
      expect(fake.calls[1].query.get('pageSize')).toBe('10');

      await expect(
        dispatch(client(), [
          'lake',
          'datasets',
          'delete',
          '--dataset',
          'coreweave-news',
        ])
      ).rejects.toThrow(/--confirm coreweave-news/);
      await dispatch(client(), [
        'lake',
        'datasets',
        'delete',
        '--dataset',
        'coreweave-news',
        '--confirm',
        'coreweave-news',
      ]);
      expect(fake.calls.map((c) => `${c.method} ${c.path}`)).toEqual([
        'POST /me/datasets',
        'GET /me/datasets',
        'DELETE /me/datasets/coreweave-news',
      ]);
    });

    it('writes records inline or from an ALFS file', async () => {
      const fake = fakeV2({
        'POST /me/dataset-records': () => written,
        'GET /fs/read': () =>
          new Response('{"key":"u3","data":{"url":"u3"}}\n', {
            headers: { 'content-type': 'application/x-ndjson' },
          }),
      });
      restore = fake.restore;
      await expect(
        dispatch(client(), [
          'lake',
          'records',
          'write',
          '--dataset',
          'coreweave-news',
          '--if-absent',
          '--records',
          '[{"key":"u1","time":"2026-12-01T00:00:00Z","entities":["CRWV"],"data":{"url":"u1"},"text":"x"}]',
        ])
      ).resolves.toEqual(written);
      expect(fake.calls[0].body).toEqual({
        dataset: 'coreweave-news',
        ifAbsent: true,
        records: [
          {
            key: 'u1',
            time: '2026-12-01T00:00:00Z',
            entities: ['CRWV'],
            dataJson: '{"url":"u1"}',
            text: 'x',
          },
        ],
      });
      await dispatch(client(), [
        'lake',
        'records',
        'write',
        '--dataset',
        'coreweave-news',
        '--create',
        '--key-fields',
        'url',
        '--records-path',
        '~/inbox/items.jsonl',
      ]);
      expect(fake.calls[1].query.get('path')).toBe('~/inbox/items.jsonl');
      expect(fake.calls[2].body).toEqual({
        dataset: 'coreweave-news',
        createIfMissing: true,
        spec: { keyFields: ['url'] },
        records: [{ key: 'u3', dataJson: '{"url":"u3"}' }],
      });
    });

    it('queries across datasets and pages', async () => {
      const page = { items: [record('u1')], nextPageToken: 'tok' };
      const fake = fakeV2({ 'POST /dataset-queries': () => page });
      restore = fake.restore;
      await expect(
        dispatch(client(), [
          'lake',
          'query',
          '--datasets',
          'coreweave-news,chip-research',
          '--entities',
          'CRWV',
          '--from',
          '2026-09-01T00:00:00Z',
          '--where',
          '{"data.rank":{"gte":3}}',
          '--text',
          'capacity',
          '--order',
          'oldest',
          '--text-chars',
          '300',
          '--page-token',
          'prev',
        ])
      ).resolves.toEqual(page);
      expect(fake.calls[0].body).toEqual({
        datasets: ['coreweave-news', 'chip-research'],
        entities: ['CRWV'],
        from: '2026-09-01T00:00:00.000Z',
        whereJson: '{"data.rank":{"gte":3}}',
        text: 'capacity',
        order: 'OLDEST_FIRST',
        textChars: 300,
        pageToken: 'prev',
      });
    });

    it('stores an object from ALFS with its text and reads it back', async () => {
      const pdf = '%PDF-1.7 cowos';
      const fake = fakeV2({
        'GET /fs/read': [
          () =>
            new Response(pdf, {
              headers: { 'content-type': 'application/pdf' },
            }),
          () =>
            new Response('CoWoS notes', {
              headers: { 'content-type': 'text/markdown' },
            }),
        ],
        'POST /me/dataset-objects': () => ({
          key: 'abc',
          status: 'CREATED',
          error: null,
          object: {
            name: 'cowos.pdf',
            contentType: 'application/pdf',
            size: 14,
            sha256: 'abc',
            path: null,
          },
        }),
        'GET /me/datasets/chip-research/objects/abc/content': () =>
          new Response('cowos', {
            status: 206,
            headers: { 'content-type': 'application/pdf' },
          }),
      });
      restore = fake.restore;
      await dispatch(client(), [
        'lake',
        'objects',
        'put',
        '--dataset',
        'chip-research',
        '--path',
        '~/attachments/cowos.pdf',
        '--text-path',
        '~/attachments/cowos.md',
        '--entities',
        'TSM,NVDA',
        '--create',
      ]);
      const body = fake.calls[2].body as Record<string, unknown>;
      expect(
        Buffer.from(body.contentBase64 as string, 'base64').toString()
      ).toBe(pdf);
      expect(body).toMatchObject({
        dataset: 'chip-research',
        name: 'cowos.pdf',
        text: 'CoWoS notes',
        entities: ['TSM', 'NVDA'],
        createIfMissing: true,
      });
      const bytes = await dispatch(client(), [
        'lake',
        'objects',
        'get',
        '--dataset',
        'chip-research',
        '--key',
        'abc',
        '--offset',
        '9',
        '--size',
        '5',
      ]);
      expect(new TextDecoder().decode(bytes as ArrayBuffer)).toBe('cowos');
      expect(fake.calls[3].headers.Range).toBe('bytes=9-13');
    });

    it('surfaces lake problems', async () => {
      restore = fakeV2({
        'POST /dataset-queries': () =>
          problem(400, 'INVALID_ARGUMENT', { reason: 'DATA_LAKE_SCAN_LIMIT' }),
      }).restore;
      await expect(dispatch(client(), ['lake', 'query'])).rejects.toMatchObject(
        { status: 400 }
      );
    });
  });
}

describe('lake local files', () => {
  it('reads --file only in the terminal catalog', async () => {
    await expect(
      embedded(client(), [
        'lake',
        'objects',
        'put',
        '--dataset',
        'x',
        '--file',
        './a.pdf',
      ])
    ).rejects.toThrow(/is not supported/);
  });
});

/**
 * A resumable object storage session at https://storage.test/session: it
 * takes Content-Range chunks, answers status queries, and fails the requests
 * listed in failAt (by number) with 503.
 */
function storage(size: number, failAt: number[] = []) {
  const held = new Uint8Array(size);
  let next = 0;
  let n = 0;
  const puts: string[] = [];
  const handler = async (input: unknown, init?: RequestInit) => {
    expect(String(input)).toBe('https://storage.test/session');
    const headers = (init?.headers ?? {}) as Record<string, string>;
    expect(headers.Authorization).toBeUndefined();
    const range = headers['Content-Range'];
    puts.push(range);
    n++;
    const status = /^bytes \*\/(\d+)$/.exec(range);
    if (!status) {
      const m = /^bytes (\d+)-(\d+)\/(\d+)$/.exec(range)!;
      if (failAt.includes(n)) return new Response('busy', { status: 503 });
      const start = Number(m[1]);
      expect(start).toBe(next);
      const body = new Uint8Array(init!.body as Uint8Array);
      held.set(body, start);
      next = start + body.byteLength;
    }
    if (next === size) return new Response('{}', { status: 200 });
    return new Response('', {
      status: 308,
      headers: next > 0 ? { range: `bytes=0-${next - 1}` } : {},
    });
  };
  return { handler, held, puts };
}

function withStorage(handler: (input: unknown, init?: RequestInit) => unknown) {
  const v2 = globalThis.fetch;
  globalThis.fetch = (async (input: unknown, init?: RequestInit) =>
    String(input).startsWith('https://storage.test/')
      ? handler(input, init)
      : v2(input as string, init)) as typeof fetch;
  return () => {
    globalThis.fetch = v2;
  };
}

const ticket = {
  id: 'dataset_object_upload_0hk',
  uploadUrl: 'https://storage.test/session',
  expiresAt: at,
  stored: null,
};

const stored = {
  key: 'call',
  status: 'CREATED',
  error: null,
  object: {
    name: 'call.mp4',
    contentType: 'video/mp4',
    size: 0,
    sha256: 'ab'.repeat(32),
    path: null,
  },
};

describe('lake direct uploads', () => {
  it('sends chunks straight to storage, resumes after a failure, then records the object', async () => {
    const size = (1 << 20) + 5;
    const data = new Uint8Array(size).map((_, i) => i % 251);
    const fake = fakeV2({
      'POST /me/dataset-object-uploads': () => ticket,
      'POST /me/dataset-object-uploads/dataset_object_upload_0hk/complete':
        () => stored,
    });
    const store = storage(size, [3]);
    const unwrap = withStorage(store.handler);
    restore = () => {
      unwrap();
      fake.restore();
    };
    const progress: number[] = [];
    const got = await client().lake.uploadObject(
      {
        dataset: 'videos',
        name: 'call.mp4',
        contentType: 'video/mp4',
        sha256: 'ab'.repeat(32),
        md5: 'md5==',
        key: 'call',
        entities: ['NVDA'],
        text: 'earnings call',
      },
      { size, read: (o, l) => data.subarray(o, o + l) },
      {
        chunkSize: 256 << 10,
        onProgress: (n) => progress.push(n),
        fetch: globalThis.fetch,
      }
    );
    expect(got.status).toBe('CREATED');
    expect(Buffer.compare(store.held, data)).toBe(0);
    expect(store.puts).toEqual([
      'bytes 0-262143/1048581',
      'bytes 262144-524287/1048581',
      'bytes 524288-786431/1048581',
      'bytes */1048581',
      'bytes 524288-786431/1048581',
      'bytes 786432-1048575/1048581',
      'bytes 1048576-1048580/1048581',
    ]);
    expect(progress.at(-1)).toBe(size);
    expect(fake.calls[0].body).toEqual({
      dataset: 'videos',
      name: 'call.mp4',
      contentType: 'video/mp4',
      sha256: 'ab'.repeat(32),
      md5: 'md5==',
      key: 'call',
      size,
    });
    expect(fake.calls[1].body).toMatchObject({
      dataset: 'videos',
      name: 'call.mp4',
      sha256: 'ab'.repeat(32),
      key: 'call',
      entities: ['NVDA'],
      text: 'earnings call',
    });
  });

  it('gives up when storage keeps nothing of a chunk', async () => {
    const fake = fakeV2({ 'POST /me/dataset-object-uploads': () => ticket });
    let puts = 0;
    const unwrap = withStorage(() => {
      puts++;
      return new Response('', { status: 308 });
    });
    restore = () => {
      unwrap();
      fake.restore();
    };
    await expect(
      client().lake.uploadObject(
        { dataset: 'videos', name: 'a.mp4', sha256: 'ab'.repeat(32) },
        { size: 10, read: () => new Uint8Array(10) },
        { retries: 1 }
      )
    ).rejects.toThrow(/direct upload failed at byte 0/);
    expect(puts).toBe(3); // chunk, status query, chunk
    expect(fake.calls).toHaveLength(1); // never completed
  });

  it('passes its signal to the API requests too', async () => {
    const fake = fakeV2({ 'POST /me/dataset-object-uploads': () => ticket });
    restore = fake.restore;
    const ctl = new AbortController();
    ctl.abort();
    await expect(
      client().lake.uploadObject(
        { dataset: 'videos', name: 'a.mp4', sha256: 'ab'.repeat(32) },
        { size: 10, read: () => new Uint8Array(10) },
        { signal: ctl.signal }
      )
    ).rejects.toBeDefined();
    expect(fake.calls).toHaveLength(0);
  });

  it('sends nothing when the lake already holds the content', async () => {
    const fake = fakeV2({
      'POST /me/dataset-object-uploads': () => ({
        id: null,
        uploadUrl: null,
        expiresAt: null,
        stored: { ...stored, status: 'SKIPPED' },
      }),
    });
    restore = fake.restore;
    const got = await client().lake.uploadObject(
      { dataset: 'videos', name: 'call.mp4', sha256: 'ab'.repeat(32) },
      {
        size: 10,
        read: () => {
          throw new Error('no byte is read');
        },
      }
    );
    expect(got.status).toBe('SKIPPED');
    expect(fake.calls).toHaveLength(1);
  });

  it('uploads a large --file directly and downloads with --output in ranges', async () => {
    const size = (48 << 20) + 3;
    const fake = fakeV2({
      'POST /me/dataset-object-uploads': () => ticket,
      'POST /me/dataset-object-uploads/dataset_object_upload_0hk/complete':
        () => stored,
      'GET /me/datasets/videos/records/call': [
        () => ({
          ...record('call'),
          object: { ...stored.object, sha256: 'cd'.repeat(32), offset: 0 },
        }),
        () => ({
          ...record('call'),
          object: { ...stored.object, sha256: 'ef'.repeat(32), offset: 0 },
        }),
      ],
      'GET /me/datasets/videos/objects/call/content': [
        () =>
          new Response('abc', {
            status: 206,
            headers: {
              'content-type': 'video/mp4',
              'content-range': 'bytes 0-2/5',
            },
          }),
        () =>
          new Response('de', {
            status: 206,
            headers: {
              'content-type': 'video/mp4',
              'content-range': 'bytes 3-4/5',
            },
          }),
        () =>
          new Response('abcde', {
            status: 206,
            headers: {
              'content-type': 'video/mp4',
              'content-range': 'bytes 0-4/5',
            },
          }),
      ],
    });
    const store = storage(size);
    const unwrap = withStorage(store.handler);
    restore = () => {
      unwrap();
      fake.restore();
    };
    const writes: Array<[string, boolean]> = [];
    const localFiles = {
      readText: () => '',
      readBytes: () => {
        throw new Error('a large file is never read whole');
      },
      size: () => size,
      readRange: (_: string, offset: number, length: number) =>
        new Uint8Array(Math.min(length, size - offset)).fill(7),
      digest: () => ({ sha256: 'cd'.repeat(32), md5: 'bWQ1' }),
      writeBytes: (_: string, data: Uint8Array, append: boolean) => {
        writes.push([new TextDecoder().decode(data), append]);
      },
    };
    const got = await dispatchCli(
      client(),
      [
        'lake',
        'objects',
        'put',
        '--dataset',
        'videos',
        '--file',
        './call.mp4',
        '--key',
        'call',
        '--content-type',
        'video/mp4',
      ],
      undefined,
      { localFiles }
    );
    expect(got).toMatchObject({ status: 'CREATED' });
    expect(fake.calls[0].body).toMatchObject({
      dataset: 'videos',
      name: 'call.mp4',
      size,
      sha256: 'cd'.repeat(32),
      md5: 'bWQ1',
    });
    expect(store.puts).toHaveLength(4);

    const out = await dispatchCli(
      client(),
      [
        'lake',
        'objects',
        'get',
        '--dataset',
        'videos',
        '--key',
        'call',
        '--output',
        './out.mp4',
      ],
      undefined,
      { localFiles }
    );
    expect(writes).toEqual([
      ['abc', false],
      ['de', true],
    ]);
    expect(out).toMatchObject({ path: './out.mp4', size: 5 });
    await expect(
      dispatchCli(
        client(),
        [
          'lake',
          'objects',
          'get',
          '--dataset',
          'videos',
          '--key',
          'call',
          '--output',
          './out.mp4',
        ],
        undefined,
        { localFiles }
      )
    ).rejects.toThrow(/does not match its SHA-256/);
    expect(fake.calls.map((c) => c.headers.Range).filter(Boolean)).toEqual([
      `bytes=0-${(32 << 20) - 1}`,
      `bytes=3-${3 + (32 << 20) - 1}`,
      `bytes=0-${(32 << 20) - 1}`,
    ]);
  });
});
