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

/** One endpoint row from a skill summary's endpoints table. */
export interface DataSkillEndpointMatch {
  skill: string;
  file: string;
  method: string;
  /** Full request path (prefix applied when the table lists a relative path). */
  path: string;
  description: string;
  /** Query words this endpoint matched. */
  matched: string[];
  score: number;
}

export interface DataSkillMatch {
  skill: string;
  description: string;
  matched: string[];
  score: number;
}

export interface DataSkillsFindResult {
  query: string;
  /** Best endpoint, or null when no endpoint row matched the query. */
  match: DataSkillEndpointMatch | null;
  /** Full documentation of `match` (the same doc `endpoint` returns). */
  endpoint?: SkillDoc;
  /** Why `endpoint` is missing although `match` is set; retry with `endpoint`. */
  endpoint_error?: string;
  /** The matched skill's summary, when requested. */
  summary?: SkillDoc;
  /** Next-best endpoints, best first. */
  candidates: DataSkillEndpointMatch[];
  /** When no endpoint matched: skills whose summary mentions the query. */
  skills?: DataSkillMatch[];
  /** Skills whose summary could not be fetched; their endpoints were not searched. */
  unavailable?: string[];
}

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
   * Find the endpoint for a topic in one call: reads every skill summary
   * concurrently, ranks the endpoints tables against the query, and returns
   * the best endpoint's full documentation plus the next candidates.
   */
  async find(params: {
    query: string;
    limit?: number;
    summary?: boolean;
  }): Promise<DataSkillsFindResult> {
    const query = params.query.trim();
    const tokens = queryTokens(query);
    if (tokens.length === 0) {
      throw new Error(
        'data-skills find needs a keyword such as "treasury yield"'
      );
    }
    const limit = Math.max(0, Math.min(params.limit ?? 5, 20));
    const listRes = (await this.client._request('GET', '/api/v1/skills', {
      baseUrl: this.client.arraysBaseUrl,
      noAuth: true,
    })) as Envelope<SkillSummary[]>;
    const skills = listRes.data ?? [];
    const settled = await Promise.allSettled(
      skills.map(async (skill) => {
        const res = (await this.client._request(
          'GET',
          `/api/v1/skills/${encodeURIComponent(skill.name)}`,
          { baseUrl: this.client.arraysBaseUrl, noAuth: true }
        )) as Envelope<SkillDoc[]>;
        const doc = res.data?.[0];
        if (!doc) throw new Error(`empty summary for ${skill.name}`);
        return doc;
      })
    );

    const endpoints: DataSkillEndpointMatch[] = [];
    const skillMatches: DataSkillMatch[] = [];
    const unavailable: string[] = [];
    const docs = new Map<string, SkillDoc>();
    settled.forEach((outcome, index) => {
      const skill = skills[index]!;
      if (outcome.status === 'rejected') {
        unavailable.push(skill.name);
        return;
      }
      const doc = outcome.value;
      docs.set(skill.name, doc);
      const skillWords = textWords(`${skill.name} ${skill.description ?? ''}`);
      const contentWords = textWords(doc.content ?? '');
      for (const row of parseEndpointRows(doc.content ?? '')) {
        const fileWords = textWords(`${row.file} ${row.path}`);
        const descWords = textWords(row.description);
        const exampleWords = textWords(row.context);
        const matched: string[] = [];
        let score = 0;
        for (const token of tokens) {
          const weight =
            3 * Number(hasWord(token, fileWords)) +
            2 * Number(hasWord(token, descWords)) +
            Number(hasWord(token, skillWords)) +
            Number(hasWord(token, exampleWords));
          if (weight > 0) {
            matched.push(token);
            score += weight;
          }
        }
        if (matched.length > 0) {
          endpoints.push({
            skill: skill.name,
            file: row.file,
            method: row.method,
            path: row.path,
            description: row.description,
            matched,
            score,
          });
        }
      }
      const matched = tokens.filter(
        (token) => hasWord(token, skillWords) || hasWord(token, contentWords)
      );
      if (matched.length > 0) {
        skillMatches.push({
          skill: skill.name,
          description: skill.description ?? '',
          matched,
          score: matched.length,
        });
      }
    });

    endpoints.sort(
      (a, b) => b.matched.length - a.matched.length || b.score - a.score
    );
    const best = endpoints[0] ?? null;
    const result: DataSkillsFindResult = {
      query,
      match: best,
      candidates: endpoints.slice(1, 1 + limit),
    };
    if (best) {
      try {
        result.endpoint = await this.endpoint({
          name: best.skill,
          file: best.file,
        });
      } catch (err) {
        result.endpoint_error =
          err instanceof Error ? err.message : String(err);
      }
      if (params.summary) result.summary = docs.get(best.skill);
    } else {
      skillMatches.sort((a, b) => b.score - a.score);
      result.skills = skillMatches.slice(0, Math.max(limit, 1));
    }
    if (unavailable.length > 0) result.unavailable = unavailable;
    return result;
  }
}

interface EndpointRow {
  method: string;
  path: string;
  file: string;
  description: string;
  /** Summary lines (outside the table) that call this path, e.g. examples. */
  context: string;
}

/** Parses `| Method | Path | File | ... | Description |` tables. */
export function parseEndpointRows(content: string): EndpointRow[] {
  const lines = content.split('\n');
  const rows: EndpointRow[] = [];
  let prefix = '';
  let columns: string[] | null = null;
  for (const line of lines) {
    const prefixMatch = /\*\*Prefix\*\*: `([^`]+)`/.exec(line);
    if (prefixMatch) {
      prefix = prefixMatch[1]!;
      continue;
    }
    const trimmed = line.trim();
    if (!trimmed.startsWith('|')) {
      if (trimmed) columns = null;
      continue;
    }
    const cells = trimmed
      .replace(/^\|/, '')
      .replace(/\|$/, '')
      .split('|')
      .map((cell) => cell.trim());
    const lower = cells.map((cell) => cell.toLowerCase());
    if (lower.includes('file') && lower.includes('path')) {
      columns = lower;
      continue;
    }
    if (
      !columns ||
      /^[\s|:-]+$/.test(trimmed) ||
      cells.length !== columns.length
    ) {
      continue;
    }
    const cell = (name: string) =>
      (cells[columns!.indexOf(name)] ?? '').replace(/`/g, '');
    const file = cell('file');
    if (!file) continue;
    const rawPath = cell('path');
    const path = rawPath.startsWith('/') ? rawPath : prefix + rawPath;
    rows.push({
      method: cell('method') || 'GET',
      path,
      file,
      description: cells[cells.length - 1] ?? '',
      context: '',
    });
  }
  for (const row of rows) {
    const context: string[] = [];
    lines.forEach((line, index) => {
      if (!line.trim().startsWith('|') && line.includes(row.path)) {
        context.push(...lines.slice(Math.max(0, index - 2), index + 1));
      }
    });
    row.context = context.join(' ');
  }
  return rows;
}

const STOP_WORDS = new Set([
  'a',
  'an',
  'and',
  'api',
  'data',
  'for',
  'get',
  'in',
  'of',
  'on',
  'or',
  'the',
  'to',
  'with',
]);

function stem(word: string): string {
  if (word.length > 4 && word.endsWith('ies')) return `${word.slice(0, -3)}y`;
  if (word.length > 4 && word.endsWith('es')) return word.slice(0, -2);
  if (word.length > 4 && word.endsWith('s')) return word.slice(0, -1);
  return word;
}

function textWords(text: string): string[] {
  return text
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(Boolean);
}

function queryTokens(query: string): string[] {
  return [
    ...new Set(
      textWords(query)
        .filter((word) => word.length > 1 && !STOP_WORDS.has(word))
        .map(stem)
    ),
  ];
}

function hasWord(token: string, words: string[]): boolean {
  return words.some((word) => {
    if (word === token) return true;
    const base = stem(word);
    return (
      (token.length >= 3 && base.startsWith(token)) ||
      (base.length >= 4 && token.startsWith(base))
    );
  });
}

function metadataSummaryForSkill(skill: string): {
  metadata?: SkillMetadata;
} {
  const endpointCount = listSkillEndpointMetadata(skill).length;
  if (endpointCount === 0) return {};
  return { metadata: { endpoint_count: endpointCount } };
}
