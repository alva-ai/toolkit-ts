import type { AlvaClient } from '../client.js';
import { CliUsageError } from '../error.js';
import { LAKE_DIRECT_UPLOAD_THRESHOLD } from '../resources/lake.js';
import type { Schema } from '../platformApi.js';
import type { CommandOptions } from './commandDefinitions.js';
import { optionalRfc3339Flag } from './timeFlags.js';

const SPEC_FLAGS = [
  'description',
  'tags',
  'key-fields',
  'time-field',
  'entity-fields',
  'mode',
];
const PAGE_FLAGS = ['page-size', 'page-token'];

/**
 * The lake command tree, shared by the terminal and embedded catalogs so the
 * two keep the same paths and flags. Local-file flags (--file, --text-file)
 * exist only in the terminal; both read inputs from ALFS paths.
 */
export function lakeCommands(
  local: boolean
): ReadonlyArray<readonly [string, CommandOptions]> {
  const files = (...names: string[]) => (local ? names : []);
  return [
    ['lake', {}],
    ['lake summary', {}],
    ['lake datasets', {}],
    ['lake datasets list', { values: PAGE_FLAGS }],
    ['lake datasets get', { values: ['dataset'] }],
    ['lake datasets create', { values: ['dataset', ...SPEC_FLAGS] }],
    ['lake datasets update', { values: ['dataset', 'description', 'tags'] }],
    ['lake datasets delete', { values: ['dataset', 'confirm'] }],
    ['lake records', {}],
    [
      'lake records write',
      {
        values: [
          'dataset',
          'records',
          'records-path',
          ...files('file'),
          ...SPEC_FLAGS,
        ],
        booleans: ['if-absent', 'create'],
      },
    ],
    [
      'lake records list',
      {
        values: [
          'dataset',
          'from',
          'to',
          'entities',
          'tags',
          'text',
          'order',
          'text-chars',
          ...PAGE_FLAGS,
        ],
      },
    ],
    ['lake records get', { values: ['dataset', 'key', 'text-chars'] }],
    ['lake records delete', { values: ['dataset', 'key'] }],
    ['lake objects', {}],
    [
      'lake objects put',
      {
        values: [
          'dataset',
          'path',
          ...files('file'),
          'name',
          'content-type',
          'key',
          'time',
          'entities',
          'tags',
          'source-url',
          'source-kind',
          'collector',
          'run',
          'text',
          'text-path',
          ...files('text-file'),
          'data',
          ...SPEC_FLAGS,
        ],
        booleans: ['create'],
      },
    ],
    [
      'lake objects get',
      { values: ['dataset', 'key', 'offset', 'size', ...files('output')] },
    ],
    [
      'lake query',
      {
        values: [
          'datasets',
          'from',
          'to',
          'entities',
          'tags',
          'where',
          'text',
          'fields',
          'order',
          'text-chars',
          ...PAGE_FLAGS,
        ],
      },
    ],
  ];
}

/** Local file access the lake commands need (the Node adapter). */
export interface LakeLocalFiles {
  readText(path: string): string;
  readBytes(path: string): unknown;
  /** For large objects: a file's size, a range of it, its digests. */
  size?(path: string): number;
  readRange?(path: string, offset: number, length: number): Uint8Array;
  /** SHA-256 (hex) and MD5 (base64) of a file. */
  digest?(path: string): { sha256: string; md5: string };
  /** Writes (or, with append, appends) bytes to a file. */
  writeBytes?(path: string, data: Uint8Array, append: boolean): void;
}

/** Bytes per ranged read of an object (the gateway's limit). */
const OBJECT_READ_STEP = 32 << 20;

const GROUP = 'lake';

function usage(message: string): never {
  throw new CliUsageError(message, GROUP);
}

function need(
  flags: Record<string, string>,
  name: string,
  command: string
): string {
  const v = flags[name];
  if (v === undefined || v.trim() === '')
    usage(`--${name} is required for 'lake ${command}'`);
  return v;
}

function csv(v: string | undefined): string[] | undefined {
  if (v === undefined) return undefined;
  const items = v
    .split(',')
    .map((s) => s.trim())
    .filter((s) => s !== '');
  return items.length > 0 ? items : undefined;
}

function int(
  v: string | undefined,
  flag: string,
  command: string
): number | undefined {
  if (v === undefined) return undefined;
  if (!/^-?\d+$/.test(v.trim()))
    usage(`--${flag} must be an integer for 'lake ${command}'`);
  return Number(v);
}

function bool(v: string | undefined): boolean {
  return v !== undefined && v !== 'false';
}

function page(flags: Record<string, string>, command: string) {
  return {
    pageSize: int(flags['page-size'], 'page-size', command),
    pageToken: flags['page-token'],
  };
}

function mode(v: string | undefined): Schema<'DatasetMode'> | undefined {
  if (v === undefined) return undefined;
  const m = v.trim().toUpperCase();
  if (m !== 'UPSERT' && m !== 'APPEND')
    usage(`--mode must be upsert or append, got '${v}'`);
  return m;
}

function order(v: string | undefined): Schema<'RecordOrder'> | undefined {
  if (v === undefined) return undefined;
  const o = v.trim().toLowerCase();
  if (o === 'newest' || o === 'newest_first') return 'NEWEST_FIRST';
  if (o === 'oldest' || o === 'oldest_first') return 'OLDEST_FIRST';
  return usage(`--order must be newest or oldest, got '${v}'`);
}

/** The spec flags shared by datasets create and --create writes. */
function spec(flags: Record<string, string>): Schema<'DatasetSpecInput'> {
  return {
    description: flags['description'],
    tags: csv(flags['tags']),
    keyFields: csv(flags['key-fields']),
    timeField: flags['time-field'],
    entityFields: csv(flags['entity-fields']),
    mode: mode(flags['mode']),
  };
}

function source(
  flags: Record<string, string>
): Schema<'RecordSourceInput'> | undefined {
  const s = {
    kind: flags['source-kind'],
    url: flags['source-url'],
    collector: flags['collector'],
    run: flags['run'],
  };
  return Object.values(s).some((v) => v !== undefined) ? s : undefined;
}

/**
 * Records given as a JSON array or object (--json), or as a JSON array or
 * JSON Lines file (--file). A record may give `data` as an object instead
 * of `dataJson` text.
 */
export function parseRecords(
  text: string,
  command: string
): Schema<'RecordInput'>[] {
  const trimmed = text.trim();
  let values: unknown[];
  try {
    if (trimmed.startsWith('[')) {
      values = JSON.parse(trimmed) as unknown[];
    } else if (trimmed.startsWith('{') && !trimmed.includes('\n')) {
      values = [JSON.parse(trimmed)];
    } else {
      values = trimmed
        .split('\n')
        .filter((l) => l.trim() !== '')
        .map((l) => JSON.parse(l) as unknown);
    }
  } catch {
    return usage(
      `records for 'lake ${command}' must be a JSON array, a JSON object or JSON Lines`
    );
  }
  if (values.length === 0) usage(`no records for 'lake ${command}'`);
  return values.map((v, i) => {
    if (v === null || typeof v !== 'object' || Array.isArray(v)) {
      return usage(`record ${i} for 'lake ${command}' is not a JSON object`);
    }
    const { data, ...rest } = v as Record<string, unknown>;
    const out = rest as Schema<'RecordInput'>;
    if (data !== undefined) {
      if (out.dataJson !== undefined)
        usage(`record ${i} gives both data and dataJson`);
      out.dataJson = JSON.stringify(data);
    }
    return out;
  });
}

async function alfsText(client: AlvaClient, path: string): Promise<string> {
  const file = await client.fs.read({ path });
  return new TextDecoder('utf-8').decode(file.data);
}

function toBytes(value: unknown): Uint8Array {
  if (value instanceof Uint8Array) return value;
  if (value instanceof ArrayBuffer) return new Uint8Array(value);
  return usage('could not read the local file as bytes');
}

/**
 * Downloads a whole object to a local file in ranged reads, so an object of
 * any size streams through bounded memory.
 */
async function download(
  client: AlvaClient,
  files: LakeLocalFiles | undefined,
  dataset: string,
  key: string,
  output: string
): Promise<unknown> {
  if (!files?.writeBytes)
    usage(
      `'lake objects get --output' needs local file access (the Node.js CLI)`
    );
  // The record names the object's SHA-256: a download that does not match
  // it mixed versions (the object was replaced meanwhile) and is refused.
  const record = await client.lake.getRecord(dataset, key, { textChars: 0 });
  const expected = record.object?.sha256;
  let offset = 0;
  let total = -1;
  let contentType = 'application/octet-stream';
  while (total < 0 || offset < total) {
    const part = await client.lake.readObject(dataset, key, {
      range: `bytes=${offset}-${offset + OBJECT_READ_STEP - 1}`,
    });
    const data = new Uint8Array(part.data);
    contentType = part.contentType;
    const m = /\/(\d+)$/.exec(part.contentRange ?? '');
    total = m ? Number(m[1]) : offset + data.byteLength;
    files.writeBytes(output, data, offset > 0);
    offset += data.byteLength;
    if (data.byteLength === 0) break;
  }
  const sha256 = files.digest?.(output).sha256;
  if (sha256 !== undefined && expected && sha256 !== expected) {
    throw new Error(
      `the download of ${dataset}/${key} does not match its SHA-256 (the object changed meanwhile?); download it again`
    );
  }
  return { path: output, size: offset, contentType, sha256 };
}

export async function dispatchLake(
  client: AlvaClient,
  path: string[],
  flags: Record<string, string>,
  files: LakeLocalFiles | undefined
): Promise<unknown> {
  const [noun, verb] = path;
  const cmd = [noun, verb].filter(Boolean).join(' ');
  const readText = (p: string): string => {
    if (!files)
      usage(`'lake ${cmd}' needs local file access (the Node.js CLI)`);
    return files.readText(p);
  };
  switch (noun) {
    case 'summary':
      return client.lake.summary();
    case 'query':
      return client.lake.query({
        datasets: csv(flags['datasets']),
        from: optionalRfc3339Flag(flags, 'from', 'lake query'),
        to: optionalRfc3339Flag(flags, 'to', 'lake query'),
        entities: csv(flags['entities']),
        tags: csv(flags['tags']),
        whereJson: flags['where'],
        text: flags['text'],
        fields: csv(flags['fields']),
        order: order(flags['order']),
        textChars: int(flags['text-chars'], 'text-chars', 'query'),
        ...page(flags, 'query'),
      });
    case 'datasets':
      switch (verb) {
        case 'list':
          return client.lake.listDatasets(page(flags, cmd));
        case 'get':
          return client.lake.getDataset(need(flags, 'dataset', cmd));
        case 'create':
          return client.lake.ensureDataset({
            name: need(flags, 'dataset', cmd),
            ...spec(flags),
          });
        case 'update': {
          const body: Schema<'UpdateDatasetBody'> = {};
          if (flags['description'] !== undefined)
            body.description = flags['description'];
          if (flags['tags'] !== undefined) body.tags = csv(flags['tags']) ?? [];
          return client.lake.updateDataset(need(flags, 'dataset', cmd), body);
        }
        case 'delete': {
          const name = need(flags, 'dataset', cmd);
          if (flags['confirm'] !== name) {
            usage(
              `'lake datasets delete' deletes every record: pass --confirm ${name}`
            );
          }
          await client.lake.deleteDataset(name);
          return undefined;
        }
      }
      break;
    case 'records':
      switch (verb) {
        case 'write': {
          const text =
            flags['records'] ??
            (flags['records-path'] !== undefined
              ? await alfsText(client, flags['records-path'])
              : flags['file'] !== undefined
                ? readText(flags['file'])
                : undefined);
          if (text === undefined) {
            usage(
              `--records, --records-path or --file is required for 'lake records write'`
            );
          }
          const create = bool(flags['create']);
          return client.lake.write({
            dataset: need(flags, 'dataset', cmd),
            records: parseRecords(text, cmd),
            ifAbsent: bool(flags['if-absent']) || undefined,
            createIfMissing: create || undefined,
            spec: create ? spec(flags) : undefined,
          });
        }
        case 'list':
          return client.lake.listRecords(need(flags, 'dataset', cmd), {
            from: optionalRfc3339Flag(flags, 'from', 'lake records list'),
            to: optionalRfc3339Flag(flags, 'to', 'lake records list'),
            entities: csv(flags['entities']),
            tags: csv(flags['tags']),
            text: flags['text'],
            order: order(flags['order']),
            textChars: int(flags['text-chars'], 'text-chars', cmd),
            ...page(flags, cmd),
          });
        case 'get':
          return client.lake.getRecord(
            need(flags, 'dataset', cmd),
            need(flags, 'key', cmd),
            {
              textChars: int(flags['text-chars'], 'text-chars', cmd),
            }
          );
        case 'delete':
          await client.lake.deleteRecord(
            need(flags, 'dataset', cmd),
            need(flags, 'key', cmd)
          );
          return undefined;
      }
      break;
    case 'objects':
      switch (verb) {
        case 'put': {
          const alfsPath = flags['path'];
          const file = flags['file'];
          if ((alfsPath === undefined) === (file === undefined)) {
            usage(
              `give exactly one of --path (ALFS) or --file (local) to 'lake objects put'`
            );
          }
          if (file !== undefined && !files)
            usage(
              `'lake objects put --file' needs local file access (the Node.js CLI)`
            );
          const source0 = alfsPath ?? file!;
          // A large local file goes straight to object storage, resumably;
          // anything else is read whole and sent inline.
          const size = file !== undefined ? files!.size?.(file) : undefined;
          const direct =
            size !== undefined &&
            size > LAKE_DIRECT_UPLOAD_THRESHOLD &&
            files!.readRange !== undefined &&
            files!.digest !== undefined;
          const content = direct
            ? undefined
            : alfsPath !== undefined
              ? new Uint8Array((await client.fs.read({ path: alfsPath })).data)
              : toBytes(files!.readBytes(file!));
          const text =
            flags['text'] ??
            (flags['text-path'] !== undefined
              ? await alfsText(client, flags['text-path'])
              : flags['text-file'] !== undefined
                ? readText(flags['text-file'])
                : undefined);
          const create = bool(flags['create']);
          const fields = {
            dataset: need(flags, 'dataset', cmd),
            name: flags['name'] ?? source0.split(/[\\/]/).pop() ?? 'object',
            contentType: flags['content-type'],
            key: flags['key'],
            time: optionalRfc3339Flag(flags, 'time', 'lake objects put'),
            entities: csv(flags['entities']),
            tags: csv(flags['tags']),
            source: source(flags),
            text,
            dataJson: flags['data'],
            createIfMissing: create || undefined,
            spec: create ? spec(flags) : undefined,
          };
          if (content !== undefined) {
            return client.lake.putObject({ ...fields, content });
          }
          const { sha256, md5 } = files!.digest!(file!);
          const readRange = files!.readRange!.bind(files);
          return client.lake.uploadObject(
            { ...fields, sha256, md5 },
            {
              size: size!,
              read: (offset, length) => readRange(file!, offset, length),
            }
          );
        }
        case 'get': {
          if (flags['output'] !== undefined) {
            return download(
              client,
              files,
              need(flags, 'dataset', cmd),
              need(flags, 'key', cmd),
              flags['output']
            );
          }
          const offset = int(flags['offset'], 'offset', cmd);
          const size = int(flags['size'], 'size', cmd);
          const range =
            offset === undefined && size === undefined
              ? undefined
              : size === undefined
                ? `bytes=${offset ?? 0}-`
                : `bytes=${offset ?? 0}-${(offset ?? 0) + size - 1}`;
          const obj = await client.lake.readObject(
            need(flags, 'dataset', cmd),
            need(flags, 'key', cmd),
            { range }
          );
          return obj.data;
        }
      }
      break;
  }
  return usage(`Unknown subcommand: lake ${cmd || '(none)'}`);
}
