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
    return enrichSummary(params.name, doc);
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
      throw new Error(FIND_NEEDS_KEYWORD);
    }
    const limit = params.limit ?? 5;
    if (!Number.isInteger(limit) || limit < 0 || limit > FIND_MAX_LIMIT) {
      throw new Error(
        `data-skills find limit must be an integer from 0 to ${FIND_MAX_LIMIT}`
      );
    }
    const listRes = (await this.client._request('GET', '/api/v1/skills', {
      baseUrl: this.client.arraysBaseUrl,
      noAuth: true,
    })) as Envelope<SkillSummary[]>;
    const skills = listRes.data ?? [];
    const settled = await settleWithConcurrency(
      skills,
      FIND_CONCURRENCY,
      async (skill) => {
        const res = (await this.client._request(
          'GET',
          `/api/v1/skills/${encodeURIComponent(skill.name)}`,
          { baseUrl: this.client.arraysBaseUrl, noAuth: true }
        )) as Envelope<SkillDoc[]>;
        const doc = res.data?.[0];
        if (!doc) throw new Error(`empty summary for ${skill.name}`);
        return doc;
      }
    );
    const firstFailure = settled.find(
      (outcome): outcome is PromiseRejectedResult =>
        outcome.status === 'rejected'
    );
    if (
      firstFailure &&
      settled.every((outcome) => outcome.status === 'rejected')
    ) {
      const reason =
        firstFailure.reason instanceof Error
          ? firstFailure.reason.message
          : String(firstFailure.reason);
      throw new Error(
        `data-skills find could not fetch any of ${skills.length} skill summaries, so nothing was searched (first error: ${reason})`
      );
    }

    const unavailable: string[] = [];
    const docs = new Map<string, SkillDoc>();
    const skillMatches: DataSkillMatch[] = [];
    const indexed: IndexedRow[] = [];
    settled.forEach((outcome, index) => {
      const skill = skills[index]!;
      if (outcome.status === 'rejected') {
        unavailable.push(skill.name);
        return;
      }
      const doc = outcome.value;
      docs.set(skill.name, doc);
      const skillWords = textWords(`${skill.name} ${skill.description ?? ''}`);
      const rows = parseEndpointRows(doc.content ?? '');
      // Path words every row of the skill shares (e.g. "api", "v1", "macro")
      // say nothing about a single endpoint.
      const sharedPathWords =
        rows.length > 1
          ? rows
              .map((row) => new Set(textWords(row.path)))
              .reduce((a, b) => new Set([...a].filter((word) => b.has(word))))
          : new Set<string>();
      for (const row of rows) {
        indexed.push({
          skill: skill.name,
          row,
          fileWords: textWords(
            `${row.file} ${textWords(row.path)
              .filter((word) => !sharedPathWords.has(word))
              .join(' ')}`
          ),
          descWords: textWords(row.description),
          exampleWords: textWords(row.context),
          skillWords,
        });
      }
      const contentWords = textWords(doc.content ?? '');
      const matched = tokens
        .filter(
          (token) =>
            matchesToken(token, skillWords) || matchesToken(token, contentWords)
        )
        .map((token) => token.word);
      if (matched.length > 0) {
        skillMatches.push({
          skill: skill.name,
          description: skill.description ?? '',
          matched,
          score: matched.length,
        });
      }
    });

    // A query word found in many endpoint rows ("stock", "price") tells
    // less than a rare one ("treasury"), so weights scale with its rarity.
    const rarity = tokens.map((token) => {
      // Same row fields the ranking counts as the row's own match.
      const rows = indexed.filter(
        (entry) =>
          matchesToken(token, entry.fileWords) > 0 ||
          matchesToken(token, entry.descWords) > 0 ||
          matchesToken(token, entry.exampleWords) > 0
      ).length;
      return Math.log(1 + indexed.length / Math.max(1, rows));
    });
    const ranked: { own: number; match: DataSkillEndpointMatch }[] = [];
    for (const entry of indexed) {
      const matched: string[] = [];
      let own = 0;
      let score = 0;
      tokens.forEach((token, index) => {
        const file = matchesToken(token, entry.fileWords);
        const desc = matchesToken(token, entry.descWords);
        const inSkill = matchesToken(token, entry.skillWords);
        const example = matchesToken(token, entry.exampleWords);
        const rowWeight = 3 * file + 2 * desc + example;
        // A direct or equivalent match counts 1, a broader-term match 0.5.
        own += Math.max(file, desc, example);
        // A skill-level match is a flat bonus: its words are not counted in
        // row rarity, so rarity would overrate them.
        score += rowWeight * rarity[index]! ** 2 + inSkill;
        if (rowWeight + inSkill > 0) matched.push(token.word);
      });
      if (own > 0) {
        ranked.push({
          own,
          match: {
            skill: entry.skill,
            file: entry.row.file,
            method: entry.row.method,
            path: entry.row.path,
            description: entry.row.description,
            matched,
            score: Math.round(score * 100) / 100,
          },
        });
      }
    }

    // Rank by how many query words the row itself matches (file, path,
    // description, examples; broader synonyms count half), then by the
    // rarity-weighted score; skill and file names break exact ties so a
    // catalog reorder does not change the result.
    ranked.sort(
      (a, b) =>
        b.own - a.own ||
        b.match.score - a.match.score ||
        a.match.skill.localeCompare(b.match.skill) ||
        a.match.file.localeCompare(b.match.file)
    );
    const endpoints = ranked.map((entry) => entry.match);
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
      const doc = docs.get(best.skill);
      if (params.summary && doc) {
        result.summary = enrichSummary(best.skill, doc);
      }
    } else {
      skillMatches.sort(
        (a, b) => b.score - a.score || a.skill.localeCompare(b.skill)
      );
      result.skills = skillMatches.slice(0, Math.max(limit, 1));
    }
    if (unavailable.length > 0) result.unavailable = unavailable;
    return result;
  }
}

/** Most candidates `find` returns. */
export const FIND_MAX_LIMIT = 20;

/** Summaries fetched at once, to keep one lookup from bursting the gateway. */
const FIND_CONCURRENCY = 6;

async function settleWithConcurrency<T, R>(
  items: T[],
  concurrency: number,
  task: (item: T) => Promise<R>
): Promise<PromiseSettledResult<R>[]> {
  const results: PromiseSettledResult<R>[] = new Array(items.length);
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const index = next++;
      try {
        results[index] = {
          status: 'fulfilled',
          value: await task(items[index]!),
        };
      } catch (reason) {
        results[index] = { status: 'rejected', reason };
      }
    }
  };
  await Promise.all(
    Array.from({ length: Math.min(concurrency, items.length) }, worker)
  );
  return results;
}

export const FIND_NEEDS_KEYWORD =
  'data-skills find needs a keyword such as "treasury yield"';

/** True when the query has a word `find` can search for. */
export function hasSearchableWords(query: string): boolean {
  return queryTokens(query).length > 0;
}

function enrichSummary(name: string, doc: SkillDoc): SkillDoc {
  const endpointMetadata = listSkillEndpointMetadata(name);
  return {
    ...doc,
    ...metadataSummaryForSkill(name),
    ...(endpointMetadata.length > 0
      ? { endpoint_metadata: endpointMetadata }
      : {}),
  };
}

interface IndexedRow {
  skill: string;
  row: EndpointRow;
  fileWords: string[];
  descWords: string[];
  exampleWords: string[];
  skillWords: string[];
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
      .replace(/(?<!\\)\|$/, '')
      .split(/(?<!\\)\|/)
      .map((cell) => cell.trim().replace(/\\\|/g, '|'));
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
    const path = rawPath.startsWith('/')
      ? rawPath
      : `${prefix.replace(/\/+$/, '')}/${rawPath}`;
    rows.push({
      method: cell('method') || 'GET',
      path,
      file,
      description: columns.includes('description')
        ? cell('description')
        : (cells[cells.length - 1] ?? ''),
      context: '',
    });
  }
  // Each non-table line's request paths, compared whole: `/price` is not
  // `/prices-history`, `/other/price` or `/price.json`. A line naming
  // several endpoints is prose, not a call, and belongs to none of them.
  const known = new Set(rows.map((row) => row.path));
  const lineCalls = lines.map((line) => {
    if (line.trim().startsWith('|')) return null;
    const called = linePaths(line).filter((path) => known.has(path));
    return new Set(called).size === 1 ? called[0]! : null;
  });
  const mentionsAny = lines.map(
    (line) =>
      !line.trim().startsWith('|') &&
      linePaths(line).some((path) => known.has(path))
  );
  rows.forEach((row) => {
    const context: string[] = [];
    lines.forEach((line, index) => {
      if (lineCalls[index] !== row.path) return;
      // Up to two lines before the call, stopping at another request.
      let start = index;
      while (start > index - 2 && start > 0 && !mentionsAny[start - 1]) {
        start -= 1;
      }
      context.push(...lines.slice(start, index + 1));
    });
    row.context = context.join(' ');
  });
  return rows;
}

/**
 * Request paths on a line: after a URL's host, after a `{base}` style
 * placeholder, or standing alone; query strings and trailing punctuation
 * are dropped.
 */
function linePaths(line: string): string[] {
  const paths: string[] = [];
  const pattern =
    /(?:https?:\/\/[^\s/"'`)]+|\}|(?<![\w./-]))(\/[\w./{}-]*[\w}])/g;
  for (const match of line.matchAll(pattern)) {
    paths.push(match[1]!);
  }
  return paths;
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

const IRREGULAR_STEMS = new Map<string, string>([
  ['indices', 'index'],
  ['indexes', 'index'],
]);

/** Singular form for plural matching: rates -> rate, taxes -> tax. */
function stem(word: string): string {
  const irregular = IRREGULAR_STEMS.get(word);
  if (irregular) return irregular;
  if (word.length <= 4 || !word.endsWith('s') || word.endsWith('ss')) {
    return word;
  }
  if (word.endsWith('ies')) return `${word.slice(0, -3)}y`;
  if (/(?:[sxz]|ch|sh)es$/.test(word)) return word.slice(0, -2);
  return word.slice(0, -1);
}

function textWords(text: string): string[] {
  const words = text
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(Boolean);
  // Index "exchange rate" the way queries read it (see queryTokens).
  for (let i = 0; i + 1 < words.length; i += 1) {
    if (FOREX_RATE_WORDS.has(words[i]!) && stem(words[i + 1]!) === 'rate') {
      words.push('forex');
      break;
    }
  }
  return words;
}

const FOREX_RATE_WORDS = new Set(['currency', 'exchange', 'forex', 'fx']);

function queryTokens(query: string): { word: string; stem: string }[] {
  const seen = new Set<string>();
  const tokens: { word: string; stem: string }[] = [];
  const words = textWords(query);
  for (let i = 0; i < words.length; i += 1) {
    const word = words[i]!;
    // "exchange rate" / "fx rate" mean currency pairs, not crypto exchanges
    // or funding rates.
    if (FOREX_RATE_WORDS.has(word) && stem(words[i + 1] ?? '') === 'rate') {
      if (!seen.has('forex')) {
        seen.add('forex');
        tokens.push({ word: `${word} ${words[i + 1]}`, stem: 'forex' });
      }
      i += 1;
      continue;
    }
    if (word.length <= 1 || STOP_WORDS.has(word)) continue;
    const base = stem(word);
    if (seen.has(base)) continue;
    seen.add(base);
    tokens.push({ word, stem: base });
  }
  return tokens;
}

/**
 * Catalog terms for everyday query words. Equivalents (fx -> forex) match
 * at full strength; broader terms (price -> kline) at half.
 */
const SYNONYMS = new Map<string, { equivalent: string[]; broader: string[] }>([
  ['bitcoin', { equivalent: ['btc'], broader: ['crypto'] }],
  ['currency', { equivalent: ['forex'], broader: [] }],
  ['ethereum', { equivalent: ['eth'], broader: ['crypto'] }],
  ['fx', { equivalent: ['forex'], broader: [] }],
  ['interest', { equivalent: [], broader: ['treasury'] }],
  // Arrays names price history after its candles.
  ['price', { equivalent: ['kline', 'ohlcv'], broader: [] }],
  ['tweet', { equivalent: ['x'], broader: [] }],
  ['twitter', { equivalent: ['x'], broader: [] }],
]);

/** 1 for the word or an equivalent, 0.5 for a broader term, else 0. */
function matchesToken(
  token: { word: string; stem: string },
  words: string[]
): number {
  if (hasWord(token.stem, words)) return 1;
  const synonyms = SYNONYMS.get(token.stem);
  if (!synonyms) return 0;
  const has = (alt: string) =>
    alt.length === 1 ? words.includes(alt) : hasWord(alt, words);
  if (synonyms.equivalent.some(has)) return 1;
  return synonyms.broader.some(has) ? 0.5 : 0;
}

/** Whole-word match after singularizing (rate = rates, index = indices). */
function hasWord(token: string, words: string[]): boolean {
  return words.some((word) => word === token || stem(word) === token);
}

function metadataSummaryForSkill(skill: string): {
  metadata?: SkillMetadata;
} {
  const endpointCount = listSkillEndpointMetadata(skill).length;
  if (endpointCount === 0) return {};
  return { metadata: { endpoint_count: endpointCount } };
}
