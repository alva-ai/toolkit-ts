import { describe, expect, it, vi } from 'vitest';
import { AlvaClient } from '../../src/client.js';
import {
  DataSkillsResource,
  DISCOVER_SCRIPT,
  parseDiscovery,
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

const DOC = { skill: 'macro', endpoint: 'macro/vix.md', content: 'doc' };
const RULES = [{ skill: 'macro', content: 'rules' }];
// A real MATCH omits metadata.result_type.
const MATCH_BODY = { data: [DOC], metadata: { skill_documents: RULES } };
const MATCH = {
  result: 'MATCH',
  endpoints: [{ endpoint: 'macro/vix.md', content: 'doc' }],
  skills: RULES,
};

function run(returnValue: unknown) {
  return {
    status: 'SUCCEEDED',
    returnValue: JSON.stringify(returnValue),
    error: null,
  };
}

function failed(error: string) {
  return { status: 'FAILED', returnValue: 'null', error };
}

function discoverClient(...runs: unknown[]) {
  const client = new AlvaClient({ apiKey: 'key' });
  const execute = vi.fn();
  for (const r of runs) execute.mockResolvedValueOnce(r);
  const ensure = vi.fn().mockResolvedValue({ renewed: true });
  Object.defineProperty(client, 'run', { value: { execute } });
  Object.defineProperty(client, 'arraysJwt', { value: { ensure } });
  return { client, execute, ensure };
}

describe('DataSkillsResource.discover', () => {
  it('runs the discovery script with the trimmed query and context', async () => {
    const { client, execute } = discoverClient(run(MATCH));
    const result = await new DataSkillsResource(client).discover({
      query: ' VIX latest level ',
      context: ' daily ',
    });
    expect(execute).toHaveBeenCalledWith({
      code: DISCOVER_SCRIPT,
      args: { query: 'VIX latest level', context: 'daily' },
    });
    expect(result).toEqual(MATCH);
  });

  it('omits an empty context and rejects an empty query', async () => {
    const { client, execute } = discoverClient(
      run({ result: 'NO_MATCH', endpoints: [], skills: [] })
    );
    const resource = new DataSkillsResource(client);
    await resource.discover({ query: 'q', context: '  ' });
    expect(execute.mock.calls[0][0].args).toEqual({ query: 'q' });
    await expect(resource.discover({ query: '  ' })).rejects.toThrow(
      /non-empty query/u
    );
    expect(execute).toHaveBeenCalledTimes(1);
  });

  it('decodes the return value once', async () => {
    // A JSON string that looks like a result is not a result.
    const { client } = discoverClient({
      status: 'SUCCEEDED',
      returnValue: JSON.stringify(
        JSON.stringify({ result: 'NO_MATCH', endpoints: [], skills: [] })
      ),
      error: null,
    });
    await expect(
      new DataSkillsResource(client).discover({ query: 'q' })
    ).rejects.toThrow(/Unexpected endpoint-docs response/u);
  });

  it('renews the Arrays JWT once after a 401 and retries', async () => {
    const { client, execute, ensure } = discoverClient(
      failed('Error: Arrays HTTP 401 TOKEN_EXPIRED'),
      run(MATCH)
    );
    const result = await new DataSkillsResource(client).discover({
      query: 'q',
    });
    expect(ensure).toHaveBeenCalledTimes(1);
    expect(execute).toHaveBeenCalledTimes(2);
    expect(result.result).toBe('MATCH');
  });

  it('provisions a missing Arrays JWT once and retries', async () => {
    const { client, execute, ensure } = discoverClient(
      failed('Error: ARRAYS_JWT unavailable'),
      run(MATCH)
    );
    const result = await new DataSkillsResource(client).discover({
      query: 'q',
    });
    expect(ensure).toHaveBeenCalledTimes(1);
    expect(execute).toHaveBeenCalledTimes(2);
    expect(result.result).toBe('MATCH');
  });

  it('reports a second 401 and other failures without retrying them', async () => {
    const twice = discoverClient(
      failed('Arrays HTTP 401'),
      failed('Arrays HTTP 401')
    );
    await expect(
      new DataSkillsResource(twice.client).discover({ query: 'q' })
    ).rejects.toThrow(/discover failed: Arrays HTTP 401/u);
    expect(twice.execute).toHaveBeenCalledTimes(2);

    for (const error of ['Arrays HTTP 403 FORBIDDEN', 'Arrays HTTP 4010']) {
      const other = discoverClient(failed(error));
      await expect(
        new DataSkillsResource(other.client).discover({ query: 'q' })
      ).rejects.toThrow(/discover failed/u);
      expect(other.ensure).not.toHaveBeenCalled();
    }
  });
});

describe('parseDiscovery', () => {
  it('accepts a match and the non-match results without documents', () => {
    expect(parseDiscovery(MATCH)).toEqual(MATCH);
    for (const result of ['NO_MATCH', 'NEEDS_CLARIFICATION', 'UNSUPPORTED']) {
      expect(parseDiscovery({ result, endpoints: [], skills: [] })).toEqual({
        result,
        endpoints: [],
        skills: [],
      });
    }
  });

  it('rejects any other shape', () => {
    for (const value of [
      null,
      'NO_MATCH',
      { ...MATCH, endpoints: [] },
      { ...MATCH, skills: [] },
      { ...MATCH, endpoints: [null] },
      { ...MATCH, skills: [{ skill: 'macro' }] },
      { result: 'NO_MATCH', endpoints: MATCH.endpoints, skills: [] },
      { result: 'OTHER', endpoints: [], skills: [] },
    ]) {
      expect(() => parseDiscovery(value), JSON.stringify(value)).toThrow(
        /Unexpected endpoint-docs response/u
      );
    }
  });
});

describe('DISCOVER_SCRIPT', () => {
  async function execute(
    args: unknown,
    reply: { ok: boolean; status: number; body?: unknown } | Error,
    jwt: string | null = 'test-jwt'
  ) {
    const calls: { url: string; init: Record<string, unknown> }[] = [];
    const modules: Record<string, unknown> = {
      env: { args },
      'secret-manager': {
        loadPlaintext: (key: string) => (key === 'ARRAYS_JWT' ? jwt : null),
      },
      'net/http': {
        fetch: async (url: string, init: Record<string, unknown>) => {
          calls.push({ url, init });
          if (reply instanceof Error) throw reply;
          return {
            ok: reply.ok,
            status: reply.status,
            json: () => {
              if (reply.body === undefined) throw new Error('not json');
              return reply.body;
            },
          };
        },
      },
    };
    const require = (name: string) => {
      if (!(name in modules)) throw new Error(`unexpected module ${name}`);
      return modules[name];
    };
    const value = await new Function('require', `return ${DISCOVER_SCRIPT}`)(
      require
    );
    return { value, calls };
  }

  const ok = (body: unknown) => ({ ok: true, status: 200, body });

  it('posts the query to endpoint-docs and returns only the documents', async () => {
    const { value, calls } = await execute(
      { query: 'q', context: 'c' },
      ok({
        ...MATCH_BODY,
        debug: 'extra',
        metadata: {
          skill_documents: [...RULES, { skill: 'other', content: 'x' }],
          trace: 'extra',
        },
      })
    );
    expect(value).toEqual(MATCH);
    expect(calls).toHaveLength(1);
    expect(calls[0].url).toBe(
      'https://data-tools.prd.arrays.org/api/v1/alva/endpoint-docs'
    );
    expect(calls[0].init.method).toBe('POST');
    expect(calls[0].init.headers).toEqual({
      Authorization: 'Bearer test-jwt',
      'Content-Type': 'application/json',
    });
    expect(JSON.parse(calls[0].init.body as string)).toEqual({
      query: 'q',
      context: 'c',
    });
  });

  it('returns the non-match results', async () => {
    for (const result_type of [
      'NO_MATCH',
      'NEEDS_CLARIFICATION',
      'UNSUPPORTED',
    ]) {
      const { value } = await execute(
        { query: 'q' },
        ok({ data: [], metadata: { result_type } })
      );
      expect(value).toEqual({ result: result_type, endpoints: [], skills: [] });
    }
  });

  it('rejects an incomplete or unknown result', async () => {
    for (const body of [
      null,
      { data: null },
      { data: [], metadata: { result_type: 'MATCH', skill_documents: RULES } },
      { data: [DOC], metadata: { skill_documents: [] } },
      {
        data: [{ ...DOC, endpoint: 'other/vix.md' }],
        metadata: { skill_documents: RULES },
      },
      {
        data: [{ ...DOC, endpoint: 'macro/' }],
        metadata: { skill_documents: RULES },
      },
      {
        data: [{ ...DOC, content: ' ' }],
        metadata: { skill_documents: RULES },
      },
      { data: [DOC], metadata: { skill_documents: [...RULES, null] } },
      {
        data: [],
        metadata: { result_type: 'NO_MATCH', skill_documents: [null] },
      },
      { data: [], metadata: { result_type: 'SOMETHING_ELSE' } },
      {
        data: [DOC],
        metadata: { result_type: 'NO_MATCH', skill_documents: RULES },
      },
    ]) {
      await expect(
        execute({ query: 'q' }, ok(body)),
        JSON.stringify(body)
      ).rejects.toThrow(/^Unexpected endpoint-docs response$/u);
    }
  });

  it('keeps only the status and an error code of an HTTP error', async () => {
    await expect(execute({ query: 'q' }, ok({}), null)).rejects.toThrow(
      /ARRAYS_JWT unavailable/u
    );
    await expect(
      execute(
        { query: 'q' },
        {
          ok: false,
          status: 401,
          body: {
            error: { code: 'TOKEN_EXPIRED', message: 'Bearer test-jwt' },
          },
        }
      )
    ).rejects.toThrow(/^Arrays HTTP 401 TOKEN_EXPIRED$/u);
    await expect(
      execute(
        { query: 'q' },
        { ok: false, status: 403, body: { error: 'Bearer test-jwt' } }
      )
    ).rejects.toThrow(/^Arrays HTTP 403$/u);
    await expect(
      execute({ query: 'q' }, { ok: false, status: 502 })
    ).rejects.toThrow(/^Arrays HTTP 502$/u);
  });

  it('drops the text of a transport error', async () => {
    const error = await execute(
      { query: 'q' },
      new Error('connect ECONNRESET; Authorization: Bearer test-jwt')
    ).catch((e: Error) => e);
    expect(error).toBeInstanceOf(Error);
    expect((error as Error).message).toBe(
      'Arrays request failed without a response'
    );
  });

  it('refuses a result that contains the JWT', async () => {
    await expect(
      execute(
        { query: 'q' },
        ok({
          data: [{ ...DOC, content: 'echo test-jwt' }],
          metadata: { skill_documents: RULES },
        })
      )
    ).rejects.toThrow(/contains the credential/u);
  });
});
