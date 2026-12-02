import { describe, expect, it, vi } from 'vitest';
import { AlvaClient } from '../../src/client.js';
import {
  DataSkillsResource,
  parseEndpointRows,
} from '../../src/resources/dataSkills.js';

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
      matched: ['treasury', 'yields'],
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
    expect(result.match?.matched).toEqual(['gold']);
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

  it('singularizes -es words without cutting the stem', async () => {
    const client = makeClient();
    routeSkills(client, {
      'arrays-data-api-macro-and-economics': MACRO_SUMMARY,
      'arrays-data-api-crypto': [
        '| Method | Path | File | Description |',
        '|---|---|---|---|',
        '| GET | `/api/v1/crypto/long-short-ratio` | `long-short-ratio` | Long/short ratio. |',
      ].join('\n'),
    });

    const result = await new DataSkillsResource(client).find({
      query: 'interest rates',
    });

    expect(result.match?.file).toBe('rates');
    expect(result.candidates.map((c) => c.file)).not.toContain(
      'long-short-ratio'
    );
  });

  it('ranks by words the row matches, not ones every row shares', async () => {
    const client = makeClient();
    routeSkills(client, {
      'arrays-data-api-equity-events': [
        '- **Prefix**: `/api/v1/stocks/`',
        '',
        '| Method | Path | File | Description |',
        '|---|---|---|---|',
        '| GET | `splits` | `splits` | Stock split history. |',
        '| GET | `earnings-calendar` | `earnings-calendar` | Upcoming and past report dates. |',
      ].join('\n'),
      'arrays-data-api-spot': [
        '| Method | Path | File | Description |',
        '|---|---|---|---|',
        '| GET | `/api/v1/stocks/kline` | `stocks-kline` | US equity OHLCV candles. |',
        '| GET | `/api/v1/crypto/kline` | `crypto-kline` | Crypto OHLCV candles. |',
      ].join('\n'),
    });

    const find = (query: string) =>
      new DataSkillsResource(client).find({ query });

    expect((await find('stock price')).match?.file).toBe('stocks-kline');
    const earnings = await find('earnings dates');
    expect(earnings.match?.file).toBe('earnings-calendar');
    expect(earnings.candidates.map((c) => c.file)).not.toContain('splits');
  });

  it('fails when no skill summary could be fetched', async () => {
    const client = makeClient();
    routeSkills(client, {
      'arrays-data-api-news': new Error('HTTP 503'),
      'arrays-data-api-macro': new Error('HTTP 503'),
    });

    await expect(
      new DataSkillsResource(client).find({ query: 'news' })
    ).rejects.toThrow(/could not fetch any of 2 skill summaries.*HTTP 503/);
  });

  it('matches whole words, not arbitrary prefixes', async () => {
    const client = makeClient();
    routeSkills(client, {
      'arrays-data-api-equity': [
        '| Method | Path | File | Description |',
        '|---|---|---|---|',
        '| GET | `/api/v1/etf/sector-weightings` | `sector-weightings` | Sector weights. |',
        '| GET | `/api/v1/stocks/sec-filings` | `sec-filings` | SEC filings. |',
        '| GET | `/api/v1/x/by-url` | `x-by-url` | Posts present at a URL. |',
      ].join('\n'),
    });
    const find = (query: string) =>
      new DataSkillsResource(client).find({ query });

    const sec = await find('SEC');
    expect(sec.match?.file).toBe('sec-filings');
    expect(sec.candidates).toEqual([]);
    expect((await find('press')).match).toBeNull();
  });

  it('does not let a prefix match or an object key match', async () => {
    const client = makeClient();
    routeSkills(client, {
      'arrays-data-api-crypto': [
        '| Method | Path | File | Description |',
        '|---|---|---|---|',
        '| GET | `/api/v1/crypto/funding-rate` | `funding-rate` | Funding rates. Constructor example. |',
        '| GET | `/api/v1/etf/holdings` | `holdings` | Fund constituents. |',
      ].join('\n'),
    });
    const find = (query: string) =>
      new DataSkillsResource(client).find({ query });

    const fund = await find('fund');
    expect(fund.match?.file).toBe('holdings');
    expect(fund.candidates).toEqual([]);
    expect((await find('gold')).match).toBeNull();
  });

  it('reads "exchange rate" as currency pairs', async () => {
    const client = makeClient();
    routeSkills(client, {
      'arrays-data-api-macro': [
        '| Method | Path | File | Description |',
        '|---|---|---|---|',
        '| GET | `/api/v1/crypto/funding-rate` | `funding-rate` | Perpetual funding rate. |',
        '| GET | `/api/v1/crypto/exchange-flows` | `exchange-flows` | Exchange inflows. |',
        '| GET | `/api/v1/macro/forex/historical` | `macro-forex-historical` | Currency pair history. |',
      ].join('\n'),
    });

    for (const query of ['exchange rate', 'fx rates']) {
      const result = await new DataSkillsResource(client).find({ query });
      expect(result.match?.file).toBe('macro-forex-historical');
    }
  });

  it('reads "exchange rate" in an endpoint description too', async () => {
    const client = makeClient();
    routeSkills(client, {
      'arrays-data-api-fx': [
        '| Method | Path | File | Description |',
        '|---|---|---|---|',
        '| GET | `/api/v1/fx` | `fx-pairs` | Exchange rates for currency pairs. |',
      ].join('\n'),
    });

    const result = await new DataSkillsResource(client).find({
      query: 'exchange rate',
    });

    expect(result.match?.file).toBe('fx-pairs');
  });

  it('prefers an equivalent synonym over a broader one', async () => {
    const client = makeClient();
    routeSkills(client, {
      'arrays-data-api-mixed': [
        '| Method | Path | File | Description |',
        '|---|---|---|---|',
        '| GET | `/api/v1/crypto/detail` | `crypto-detail` | Crypto token metadata. |',
        '| GET | `/api/v1/holdings` | `holdings` | Company BTC holdings. |',
      ].join('\n'),
    });

    const result = await new DataSkillsResource(client).find({
      query: 'bitcoin',
    });

    expect(result.match?.file).toBe('holdings');
    expect(result.candidates.map((c) => c.file)).toEqual(['crypto-detail']);
  });

  it('orders the skill fallback by name on equal scores', async () => {
    const client = makeClient();
    const summaries = {
      'arrays-data-api-zeta': 'All responses share one envelope.',
      'arrays-data-api-alpha': 'All responses share one envelope.',
    };
    routeSkills(client, summaries);

    const result = await new DataSkillsResource(client).find({
      query: 'envelope',
      limit: 1,
    });

    expect(result.skills?.map((s) => s.skill)).toEqual([
      'arrays-data-api-alpha',
    ]);
  });

  it('breaks exact ties by skill and file name', async () => {
    const client = makeClient();
    const table = (files: string[]) =>
      [
        '| Method | Path | File | Description |',
        '|---|---|---|---|',
        ...files.map(
          (f) => `| GET | \`/api/v1/${f}\` | \`${f}\` | SEC data. |`
        ),
      ].join('\n');
    routeSkills(client, { 'arrays-data-api-b': table(['sec-b', 'sec-a']) });

    const result = await new DataSkillsResource(client).find({ query: 'SEC' });

    expect(result.match?.file).toBe('sec-a');
  });

  it('fetches summaries with bounded concurrency', async () => {
    const client = makeClient();
    const summaries: Record<string, string> = {};
    for (let i = 0; i < 15; i += 1) summaries[`skill-${i}`] = MACRO_SUMMARY;
    routeSkills(client, summaries);
    const route = client._request.getMockImplementation()!;
    let inFlight = 0;
    let peak = 0;
    client._request.mockImplementation(async (...args: unknown[]) => {
      inFlight += 1;
      peak = Math.max(peak, inFlight);
      await new Promise((resolve) => setTimeout(resolve, 1));
      try {
        return await (route as (...a: unknown[]) => Promise<unknown>)(...args);
      } finally {
        inFlight -= 1;
      }
    });

    await new DataSkillsResource(client).find({ query: 'treasury' });

    expect(peak).toBeGreaterThan(1);
    expect(peak).toBeLessThanOrEqual(6);
  });

  it('orders candidates and honors limit', async () => {
    const client = makeClient();
    routeSkills(client, {
      'arrays-data-api-macro': [
        '- **Prefix**: `/api/v1/macro`',
        '',
        '| Method | Path | File | Description |',
        '|---|---|---|---|',
        '| GET | `treasury-rates` | `rates` | Treasury yield curve. |',
        '| GET | `treasury-auctions` | `auctions` | Treasury auction results. |',
        '| GET | `bills` | `bills` | Treasury bill quotes. |',
        '| GET | `gdp` | `gdp` | Gross domestic product. |',
      ].join('\n'),
    });
    const find = (limit: number) =>
      new DataSkillsResource(client).find({ query: 'treasury yield', limit });

    const result = await find(5);
    expect(result.match?.path).toBe('/api/v1/macro/treasury-rates');
    expect(result.candidates.map((c) => c.file)).toEqual(['auctions', 'bills']);
    expect((await find(1)).candidates.map((c) => c.file)).toEqual(['auctions']);
    expect((await find(0)).candidates).toEqual([]);
    await expect(find(21)).rejects.toThrow(/from 0 to 20/);
  });

  it('rejects a query with no searchable words', async () => {
    const client = makeClient();
    await expect(
      new DataSkillsResource(client).find({ query: ' the ' })
    ).rejects.toThrow(/needs a keyword/);
    expect(client._request).not.toHaveBeenCalled();
  });
});

describe('parseEndpointRows', () => {
  it('reads escaped pipes, the Description column and joins the prefix', () => {
    const rows = parseEndpointRows(
      [
        '- **Prefix**: `/api/v1/stocks`',
        '',
        '| Method | Path | File | Description | Tier |',
        '|---|---|---|---|---|',
        '| GET | `rates` | `rates` | Bid \\| ask spread. | free |',
      ].join('\n')
    );

    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      path: '/api/v1/stocks/rates',
      description: 'Bid | ask spread.',
    });
  });

  it('links example lines to the exact path only', () => {
    const rows = parseEndpointRows(
      [
        '| Method | Path | File | Description |',
        '|---|---|---|---|',
        '| GET | `/price` | `price` | Latest price. |',
        '| GET | `/prices-history` | `prices-history` | Price history. |',
        '',
        '# weekly history',
        'GET /prices-history?market=1',
        '# latest quote',
        'GET /price?token=1',
        '# another host',
        'GET /other/price?token=2',
        '# a file',
        'GET /price.json',
        '# local',
        'curl https://localhost/price?token=3',
        '# overview',
        'Use /price for one token and /prices-history for a range.',
      ].join('\n')
    );

    expect(rows.map((row) => row.file)).toEqual(['price', 'prices-history']);
    expect(rows[0]!.context).toContain('latest quote');
    expect(rows[0]!.context).not.toContain('weekly history');
    expect(rows[0]!.context).not.toContain('prices-history');
    expect(rows[0]!.context).not.toContain('another host');
    expect(rows[0]!.context).not.toContain('a file');
    expect(rows[0]!.context).toContain('local');
    expect(rows[0]!.context).not.toContain('overview');
    expect(rows[1]!.context).not.toContain('overview');
  });
});
