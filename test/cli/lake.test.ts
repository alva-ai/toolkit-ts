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
