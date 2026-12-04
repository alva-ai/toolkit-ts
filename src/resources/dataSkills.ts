import type { AlvaClient } from '../client.js';
import {
  getSkillEndpointMetadata,
  listSkillEndpointMetadata,
  type SkillEndpointMetadata,
  type SkillEndpointTier,
} from './skillEndpoints.js';

type Envelope<T> = { success: boolean; data: T; request_id?: string };

export type { SkillEndpointMetadata, SkillEndpointTier };

export interface SkillMetadata {
  endpoint_count: number;
  /** @deprecated Data-skills no longer adds local endpoint tier metadata. */
  endpoint_tier_counts?: Partial<Record<SkillEndpointTier, number>>;
  /** @deprecated Data-skills no longer adds local endpoint tier metadata. */
  pro_count?: number;
}

export interface SkillSummary {
  name: string;
  description: string;
  metadata?: SkillMetadata;
  /** @deprecated Data-skills no longer adds this local metadata. */
  endpoint_tier_counts?: Partial<Record<SkillEndpointTier, number>>;
}

export interface SkillDoc {
  name: string;
  description: string;
  content: string;
  metadata?: SkillMetadata | SkillEndpointMetadata;
  endpoint_metadata?: SkillEndpointMetadata[];
  /** @deprecated Data-skills no longer adds this local metadata. */
  endpoint_tier_counts?: Partial<Record<SkillEndpointTier, number>>;
}

/** What Arrays found for a discovery query. */
export type DataSkillsDiscoverResult =
  | 'MATCH'
  | 'NO_MATCH'
  | 'NEEDS_CLARIFICATION'
  | 'UNSUPPORTED';

export interface DataSkillsDiscovery {
  result: DataSkillsDiscoverResult;
  /** Current documents of the selected endpoints; `endpoint` is `<skill>/<file>`. */
  endpoints: { endpoint: string; content: string }[];
  /** Shared rules of each skill the endpoints belong to. */
  skills: { skill: string; content: string }[];
}

/** Arrays endpoint selection. It needs the user's Arrays JWT, which only the
 * Jagent runtime can read, so the call runs there through `run`. */
const ENDPOINT_DOCS_URL =
  'https://data-tools.prd.arrays.org/api/v1/alva/endpoint-docs';

/**
 * @internal Exported for tests. Runs in Jagent. It checks the response as the
 * Alva skill does and returns only the documents, so nothing else from the
 * response leaves the runtime: an HTTP error keeps only its status and an
 * error code, a transport error keeps no text, and a result that contains the
 * JWT is refused.
 */
export const DISCOVER_SCRIPT = `(async () => {
  const http = require("net/http");
  const { query, context } = require("env").args;
  const jwt = require("secret-manager").loadPlaintext("ARRAYS_JWT");
  if (!jwt) throw new Error("ARRAYS_JWT unavailable");
  let r;
  try {
    r = await http.fetch(${JSON.stringify(ENDPOINT_DOCS_URL)}, {
      method: "POST",
      headers: { Authorization: "Bearer " + jwt, "Content-Type": "application/json" },
      body: JSON.stringify(context ? { query, context } : { query })
    });
  } catch (e) {
    // The transport error's text may echo the request; keep none of it.
    throw new Error("Arrays request failed without a response");
  }
  let body;
  try { body = r.json(); } catch (e) { body = undefined; }
  if (!r.ok) {
    const e = body && body.error;
    const code = e && typeof e === "object" ? e.code : e;
    const safe = typeof code === "string" && /^[A-Z][A-Z0-9_]{0,63}$/.test(code);
    throw new Error("Arrays HTTP " + r.status + (safe ? " " + code : ""));
  }
  const bad = () => { throw new Error("Unexpected endpoint-docs response"); };
  if (!body || typeof body !== "object" || !Array.isArray(body.data)) bad();
  const meta = body.metadata && typeof body.metadata === "object" ? body.metadata : {};
  const docs = body.data;
  const rules = Array.isArray(meta.skill_documents) ? meta.skill_documents : [];
  const text = (v) => typeof v === "string" && v.trim() !== "";
  if (!rules.every((s) => s && typeof s === "object" && text(s.skill) && text(s.content))) bad();
  // A real MATCH omits result_type.
  const result = meta.result_type || (docs.length > 0 ? "MATCH" : "");
  const complete = (d) => d && typeof d === "object" && text(d.skill) && text(d.endpoint) &&
    text(d.content) && d.endpoint.startsWith(d.skill + "/") &&
    d.endpoint.length > d.skill.length + 1 && rules.some((s) => s.skill === d.skill);
  if (result === "MATCH" ? docs.length === 0 || !docs.every(complete)
      : !["NO_MATCH", "NEEDS_CLARIFICATION", "UNSUPPORTED"].includes(result) || docs.length > 0) bad();
  const used = docs.map((d) => d.skill);
  const out = {
    result,
    endpoints: docs.map((d) => ({ endpoint: d.endpoint, content: d.content })),
    skills: rules.filter((s) => used.includes(s.skill)).map((s) => ({ skill: s.skill, content: s.content }))
  };
  if (JSON.stringify(out).includes(jwt)) throw new Error("endpoint-docs response contains the credential");
  return out;
})();`;

const NON_MATCH_RESULTS = new Set<string>([
  'NO_MATCH',
  'NEEDS_CLARIFICATION',
  'UNSUPPORTED',
]);

export class DataSkillsResource {
  constructor(private client: AlvaClient) {}

  async list(): Promise<{ skills: SkillSummary[] }> {
    const res = (await this.client._request('GET', '/api/v1/skills', {
      baseUrl: this.client.arraysBaseUrl,
      noAuth: true,
    })) as Envelope<SkillSummary[]>;
    return {
      skills: (res.data ?? []).map((skill) => ({
        ...skill,
        ...metadataSummaryForSkill(skill.name),
      })),
    };
  }

  async summary(params: { name: string }): Promise<SkillDoc> {
    const encoded = encodeURIComponent(params.name);
    const res = (await this.client._request(
      'GET',
      `/api/v1/skills/${encoded}`,
      {
        baseUrl: this.client.arraysBaseUrl,
        noAuth: true,
      }
    )) as Envelope<SkillDoc[]>;
    const doc = res.data?.[0];
    if (!doc)
      throw new Error(`empty skills summary response for "${params.name}"`);
    const endpointMetadata = listSkillEndpointMetadata(params.name);
    return {
      ...doc,
      ...metadataSummaryForSkill(params.name),
      ...(endpointMetadata.length > 0
        ? { endpoint_metadata: endpointMetadata }
        : {}),
    };
  }

  async endpoint(params: { name: string; file: string }): Promise<SkillDoc> {
    const encoded = encodeURIComponent(params.name);
    const res = (await this.client._request(
      'GET',
      `/api/v1/skills/${encoded}`,
      {
        baseUrl: this.client.arraysBaseUrl,
        noAuth: true,
        query: { endpoint: params.file },
      }
    )) as Envelope<SkillDoc[]>;
    const doc = res.data?.[0];
    if (!doc) {
      throw new Error(
        `empty skills endpoint response for "${params.name}" file "${params.file}"`
      );
    }
    const metadata = getSkillEndpointMetadata(params.name, params.file);
    return {
      ...doc,
      ...(metadata ? { metadata } : {}),
    };
  }

  /**
   * Asks Arrays which endpoints answer a data need and returns their current
   * documents with their skills' shared rules. Runs in the Jagent runtime
   * (no Alva credits); a missing Arrays JWT or a 401 runs `ensure()` and
   * retries once.
   */
  async discover(params: {
    query: string;
    context?: string;
  }): Promise<DataSkillsDiscovery> {
    const query = params.query.trim();
    if (!query) throw new Error('discover needs a non-empty query');
    const context = params.context?.trim();
    const args = context ? { query, context } : { query };
    let run = await this.client.run.execute({ code: DISCOVER_SCRIPT, args });
    // A token that was never provisioned, or a 401, gets one ensure() and one
    // rerun. The script's errors carry no upstream text, so its status is the
    // only "Arrays HTTP" in the message.
    const error = run.status === 'FAILED' ? (run.error ?? '') : '';
    if (
      /\bARRAYS_JWT unavailable\b/.test(error) ||
      /\bArrays HTTP (\d{3})\b/.exec(error)?.[1] === '401'
    ) {
      await this.client.arraysJwt.ensure();
      run = await this.client.run.execute({ code: DISCOVER_SCRIPT, args });
    }
    if (run.status !== 'SUCCEEDED') {
      throw new Error(
        `data-skills discover failed: ${run.error ?? `run ${run.status}`}`
      );
    }
    return parseDiscovery(decodeReturnValue(run.returnValue));
  }
}

function decodeReturnValue(value: string): unknown {
  try {
    return JSON.parse(value);
  } catch {
    return undefined;
  }
}

function isTextPair<K extends string>(
  value: unknown,
  key: K
): value is Record<K | 'content', string> {
  if (!value || typeof value !== 'object') return false;
  const record = value as Record<string, unknown>;
  return typeof record[key] === 'string' && typeof record.content === 'string';
}

/** @internal Exported for tests. Checks the shape DISCOVER_SCRIPT returns. */
export function parseDiscovery(value: unknown): DataSkillsDiscovery {
  const fail = (): never => {
    throw new Error('Unexpected endpoint-docs response');
  };
  if (!value || typeof value !== 'object') return fail();
  const { result, endpoints, skills } = value as Record<string, unknown>;
  if (
    !Array.isArray(endpoints) ||
    !Array.isArray(skills) ||
    !endpoints.every((e) => isTextPair(e, 'endpoint')) ||
    !skills.every((s) => isTextPair(s, 'skill'))
  ) {
    return fail();
  }
  if (result === 'MATCH') {
    if (endpoints.length === 0 || skills.length === 0) return fail();
  } else if (
    typeof result !== 'string' ||
    !NON_MATCH_RESULTS.has(result) ||
    endpoints.length > 0 ||
    skills.length > 0
  ) {
    return fail();
  }
  return {
    result: result as DataSkillsDiscoverResult,
    endpoints: endpoints.map((e) => ({
      endpoint: e.endpoint,
      content: e.content,
    })),
    skills: skills.map((s) => ({ skill: s.skill, content: s.content })),
  };
}

function metadataSummaryForSkill(skill: string): {
  metadata?: SkillMetadata;
} {
  const endpointCount = listSkillEndpointMetadata(skill).length;
  if (endpointCount === 0) return {};
  return { metadata: { endpoint_count: endpointCount } };
}
