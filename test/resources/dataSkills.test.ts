import { describe, expect, it, vi } from 'vitest';
import { AlvaClient } from '../../src/client.js';
import { DataSkillsResource } from '../../src/resources/dataSkills.js';

function makeClient(): AlvaClient & { _request: ReturnType<typeof vi.fn> } {
  const client = new AlvaClient({ apiKey: 'key' }) as AlvaClient & {
    _request: ReturnType<typeof vi.fn>;
  };
  client._request = vi.fn();
  return client;
}

describe('DataSkillsResource', () => {
  it('adds endpoint counts without local tier enrichment', async () => {
    const client = makeClient();
    const skills = [
      {
        name: 'arrays-data-api-equity-estimates-and-targets',
        description: 'Equity estimates and targets',
      },
    ];
    client._request.mockResolvedValue({ success: true, data: skills });

    const result = await new DataSkillsResource(client).list();

    expect(result).toEqual({
      skills: [
        {
          ...skills[0],
          metadata: { endpoint_count: 4 },
        },
      ],
    });
  });

  it('adds endpoint inventory to a summary without tier fields', async () => {
    const client = makeClient();
    const doc = {
      name: 'arrays-data-api-equity-estimates-and-targets',
      description: 'Equity estimates and targets',
      content: 'summary docs',
    };
    client._request.mockResolvedValue({ success: true, data: [doc] });

    const result = await new DataSkillsResource(client).summary({
      name: doc.name,
    });

    expect(result).toMatchObject({
      ...doc,
      metadata: { endpoint_count: 4 },
    });
    expect(result.endpoint_metadata).toHaveLength(4);
    expect(result.endpoint_metadata?.[3]).toEqual({
      skill: doc.name,
      file: 'estimates-guidance',
      method: 'GET',
      path: '/api/v1/stocks/estimates-guidance',
    });
  });

  it('adds endpoint location without local access metadata', async () => {
    const client = makeClient();
    const doc = {
      name: 'estimates-guidance',
      description: 'Estimate guidance documentation',
      content: 'endpoint docs',
    };
    client._request.mockResolvedValue({ success: true, data: [doc] });

    const result = await new DataSkillsResource(client).endpoint({
      name: 'arrays-data-api-equity-estimates-and-targets',
      file: 'estimates-guidance',
    });

    expect(result).toEqual({
      ...doc,
      metadata: {
        skill: 'arrays-data-api-equity-estimates-and-targets',
        file: 'estimates-guidance',
        method: 'GET',
        path: '/api/v1/stocks/estimates-guidance',
      },
    });
  });
});

const MACRO_SUMMARY = [
  '# Arrays Data API — Macro',
  '',
  '- **Prefix**: `/api/v1/macro/`',
  '',
  '| Method | Path | File | Description |',
  '|--------|------|------|-------------|',
  '| GET | `commodity/historical` | `macro-commodity-historical` | Daily commodity OHLCV history over a date range. |',
  '| GET | `treasury-rates` | `rates` | US Treasury yield-curve history. |',
  '',
  '```python',
  '# Commodity historical — get gold price',
  'resp = requests.get(f"{base}/api/v1/macro/commodity/historical",',
  '```',
].join('\n');

const SEMI_SUMMARY = [
  '| Method | Path | File | Frequency | Description |',
  '|---|---|---|---|---|',
  '| GET | `/api/v1/other/semiconductor/dram-spot-price` | `dram-spot-price` | Daily | DRAM spot-price history. |',
].join('\n');

function routeSkills(
  client: ReturnType<typeof makeClient>,
  summaries: Record<string, string | Error>
) {
  client._request.mockImplementation(
    async (_method: string, path: string, opts: { query?: unknown }) => {
      if (path === '/api/v1/skills') {
        return {
          success: true,
          data: Object.keys(summaries).map((name) => ({
            name,
            description: `${name} docs`,
          })),
        };
      }
      const name = decodeURIComponent(path.replace('/api/v1/skills/', ''));
      const summary = summaries[name];
      if (summary instanceof Error) throw summary;
      if (opts?.query) {
        return {
          success: true,
          data: [
            { name: 'endpoint', description: '', content: 'endpoint doc' },
          ],
        };
      }
      return {
        success: true,
        data: [{ name, description: `${name} docs`, content: summary }],
      };
    }
  );
}

describe('DataSkillsResource.find', () => {
  it('returns the best endpoint with its documentation and candidates', async () => {
    const client = makeClient();
    routeSkills(client, {
      'arrays-data-api-macro-and-economics': MACRO_SUMMARY,
      'arrays-data-api-semiconductor-price': SEMI_SUMMARY,
    });

    const result = await new DataSkillsResource(client).find({
      query: 'Treasury yields',
    });

    expect(result.match).toMatchObject({
      skill: 'arrays-data-api-macro-and-economics',
      file: 'rates',
      method: 'GET',
      path: '/api/v1/macro/treasury-rates',
      matched: ['treasury', 'yield'],
    });
    expect(result.endpoint?.content).toBe('endpoint doc');
    expect(client._request).toHaveBeenCalledWith(
      'GET',
      '/api/v1/skills/arrays-data-api-macro-and-economics',
      expect.objectContaining({ query: { endpoint: 'rates' } })
    );
    expect(result.summary).toBeUndefined();
    expect(result.unavailable).toBeUndefined();
  });

  it('matches words from the summary example that calls an endpoint', async () => {
    const client = makeClient();
    routeSkills(client, {
      'arrays-data-api-macro-and-economics': MACRO_SUMMARY,
    });

    const result = await new DataSkillsResource(client).find({
      query: 'gold',
      summary: true,
    });

    expect(result.match?.file).toBe('macro-commodity-historical');
    expect(result.summary?.content).toBe(MACRO_SUMMARY);
  });

  it('reads absolute paths and extra table columns', async () => {
    const client = makeClient();
    routeSkills(client, {
      'arrays-data-api-semiconductor-price': SEMI_SUMMARY,
    });

    const result = await new DataSkillsResource(client).find({ query: 'dram' });

    expect(result.match).toMatchObject({
      file: 'dram-spot-price',
      path: '/api/v1/other/semiconductor/dram-spot-price',
      description: 'DRAM spot-price history.',
    });
  });

  it('reports skills it could not search and falls back to skill matches', async () => {
    const client = makeClient();
    routeSkills(client, {
      'arrays-data-api-macro-and-economics': `${MACRO_SUMMARY}\nAlso VIX.`,
      'arrays-data-api-news': new Error('HTTP 503'),
    });

    const result = await new DataSkillsResource(client).find({ query: 'VIX' });

    expect(result.match).toBeNull();
    expect(result.endpoint).toBeUndefined();
    expect(result.skills?.map((skill) => skill.skill)).toEqual([
      'arrays-data-api-macro-and-economics',
    ]);
    expect(result.unavailable).toEqual(['arrays-data-api-news']);
  });

  it('keeps the match when its endpoint doc cannot be fetched', async () => {
    const client = makeClient();
    routeSkills(client, {
      'arrays-data-api-macro-and-economics': MACRO_SUMMARY,
    });
    const route = client._request.getMockImplementation()!;
    client._request.mockImplementation(
      async (method: string, path: string, opts: { query?: unknown }) => {
        if (opts?.query) throw new Error('HTTP 502');
        return route(method, path, opts);
      }
    );

    const result = await new DataSkillsResource(client).find({
      query: 'treasury',
    });

    expect(result.match?.file).toBe('rates');
    expect(result.endpoint).toBeUndefined();
    expect(result.endpoint_error).toBe('HTTP 502');
  });

  it('rejects a query with no searchable words', async () => {
    const client = makeClient();
    await expect(
      new DataSkillsResource(client).find({ query: ' the ' })
    ).rejects.toThrow(/needs a keyword/);
    expect(client._request).not.toHaveBeenCalled();
  });
});
