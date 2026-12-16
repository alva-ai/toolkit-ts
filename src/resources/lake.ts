import type { AlvaClient } from '../client.js';
import { v2Path, type Schema, type V2Query } from '../platformApi.js';

export interface LakeObjectReadOptions {
  /** One HTTP range, e.g. `bytes=0-1023`. */
  range?: string;
  signal?: AbortSignal;
}

export interface LakeObjectContent {
  data: ArrayBuffer;
  contentType: string;
  contentRange: string | null;
}

/** The bytes of an object to upload directly, read a range at a time. */
export interface LakeUploadSource {
  size: number;
  read(offset: number, length: number): Promise<Uint8Array> | Uint8Array;
}

export interface LakeUploadOptions {
  /**
   * Bytes sent per request; a multiple of 256 KiB (the last chunk may be
   * shorter). Default 16 MiB.
   */
  chunkSize?: number;
  /** Failed requests in a row tolerated before giving up. Default 5. */
  retries?: number;
  /** Called after each chunk storage accepts, with the bytes it holds. */
  onProgress?(uploaded: number, size: number): void;
  signal?: AbortSignal;
  /** The fetch used for object storage (not the Alva API). */
  fetch?: typeof fetch;
}

/** A direct upload of one object: its declaration and record fields. */
export type LakeDirectUpload = Omit<Schema<'StartObjectUploadBody'>, 'size'> &
  Omit<
    Schema<'CompleteObjectUploadBody'>,
    'dataset' | 'name' | 'contentType' | 'sha256' | 'key'
  >;

/** Objects larger than this go to object storage directly (--file). */
export const LAKE_DIRECT_UPLOAD_THRESHOLD = 48 << 20;

const UPLOAD_QUANTUM = 256 << 10;

/**
 * The caller's Personal Data Lake: datasets under `~/lake/<name>` holding
 * records (structured `dataJson`, searchable `text`, provenance, entities,
 * tags) and objects (file bytes with extracted text). Collect anything; find
 * it again by time, entity, tag, field conditions or text.
 */
export class LakeResource {
  constructor(private client: AlvaClient) {}

  /** Totals and quota of the caller's lake. */
  async summary(): Promise<Schema<'DataLake'>> {
    this.client._requireAuth();
    return this.client._v2Request('GET', '/me/data-lake');
  }

  /** The caller's datasets, by name. */
  async listDatasets(
    query: V2Query<'/me/datasets', 'get'> = {}
  ): Promise<Schema<'DatasetList'>> {
    this.client._requireAuth();
    return this.client._v2Request('GET', '/me/datasets', { query });
  }

  /** Creates a dataset, or returns the existing one of that name. */
  async ensureDataset(
    body: Schema<'CreateDatasetBody'>
  ): Promise<Schema<'Dataset'>> {
    this.client._requireAuth();
    return this.client._v2Request('POST', '/me/datasets', { body });
  }

  async getDataset(name: string): Promise<Schema<'Dataset'>> {
    this.client._requireAuth();
    return this.client._v2Request('GET', v2Path`/me/datasets/${name}`);
  }

  /** Changes a dataset's description or tags. */
  async updateDataset(
    name: string,
    body: Schema<'UpdateDatasetBody'>
  ): Promise<Schema<'Dataset'>> {
    this.client._requireAuth();
    return this.client._v2Request('PATCH', v2Path`/me/datasets/${name}`, {
      body,
    });
  }

  /** Deletes a dataset and everything in it. */
  async deleteDataset(name: string): Promise<void> {
    this.client._requireAuth();
    await this.client._v2Request('DELETE', v2Path`/me/datasets/${name}`);
  }

  /**
   * Writes up to 1000 records. Each result says CREATED, UPDATED, SKIPPED
   * (unchanged, or ifAbsent and the key exists) or REJECTED (with error).
   */
  async write(
    body: Schema<'WriteRecordsBody'>
  ): Promise<Schema<'RecordsWrite'>> {
    this.client._requireAuth();
    return this.client._v2Request('POST', '/me/dataset-records', { body });
  }

  /** Stores one object (at most 64 MiB) as a record. */
  async putObject(
    body: Omit<Schema<'PutObjectBody'>, 'contentBase64'> & {
      content: Uint8Array | ArrayBuffer | string;
    }
  ): Promise<Schema<'ObjectWrite'>> {
    this.client._requireAuth();
    const { content, ...rest } = body;
    return this.client._v2Request('POST', '/me/dataset-objects', {
      body: { ...rest, contentBase64: toBase64(content) },
    });
  }

  /** Records of one dataset, newest first unless order is OLDEST_FIRST. */
  async listRecords(
    name: string,
    query: V2Query<'/me/datasets/{datasetName}/records', 'get'> = {}
  ): Promise<Schema<'RecordList'>> {
    this.client._requireAuth();
    return this.client._v2Request('GET', v2Path`/me/datasets/${name}/records`, {
      query,
    });
  }

  /** Records across datasets (all of the caller's when datasets is empty). */
  async query(
    body: Schema<'QueryRecordsBody'> = {}
  ): Promise<Schema<'RecordList'>> {
    this.client._requireAuth();
    return this.client._v2Request('POST', '/dataset-queries', { body });
  }

  /** One record with all of its text (textChars limits it). */
  async getRecord(
    name: string,
    key: string,
    query: V2Query<'/me/datasets/{datasetName}/records/{recordKey}', 'get'> = {}
  ): Promise<Schema<'Record'>> {
    this.client._requireAuth();
    return this.client._v2Request(
      'GET',
      v2Path`/me/datasets/${name}/records/${key}`,
      { query }
    );
  }

  async deleteRecord(name: string, key: string): Promise<void> {
    this.client._requireAuth();
    await this.client._v2Request(
      'DELETE',
      v2Path`/me/datasets/${name}/records/${key}`
    );
  }

  /**
   * Declares a direct upload of one object (at most 5 GiB). PUT its bytes to
   * uploadUrl, then completeObjectUpload; `stored` is set instead when an
   * upsert dataset already holds the same content under the key.
   */
  async startObjectUpload(
    body: Schema<'StartObjectUploadBody'>,
    options: { signal?: AbortSignal } = {}
  ): Promise<Schema<'ObjectUpload'>> {
    this.client._requireAuth();
    return this.client._v2Request('POST', '/me/dataset-object-uploads', {
      body,
      signal: options.signal,
    });
  }

  /** Records a direct upload once object storage holds every byte. */
  async completeObjectUpload(
    uploadId: string,
    body: Schema<'CompleteObjectUploadBody'>,
    options: { signal?: AbortSignal } = {}
  ): Promise<Schema<'ObjectWrite'>> {
    this.client._requireAuth();
    return this.client._v2Request(
      'POST',
      v2Path`/me/dataset-object-uploads/${uploadId}/complete`,
      { body, signal: options.signal }
    );
  }

  /**
   * Stores one large object without passing it through Alva: declares it,
   * sends its bytes straight to object storage in resumable chunks (a failed
   * chunk resumes from what storage holds), then records it. The caller gives
   * the content's SHA-256 (hex) and, to have storage verify the bytes, its
   * MD5 (base64).
   */
  async uploadObject(
    body: LakeDirectUpload,
    source: LakeUploadSource,
    options: LakeUploadOptions = {}
  ): Promise<Schema<'ObjectWrite'>> {
    const {
      entities,
      tags,
      source: provenance,
      text,
      dataJson,
      time,
      ...start
    } = body;
    const signal = options.signal ?? this.client.signal;
    const ticket = await this.startObjectUpload(
      { ...start, size: source.size },
      { signal }
    );
    if (ticket.stored) return ticket.stored;
    if (!ticket.id || !ticket.uploadUrl) {
      throw new Error('the lake answered an upload without an upload URL');
    }
    await sendChunks(ticket.uploadUrl, source, { ...options, signal });
    return this.completeObjectUpload(
      ticket.id,
      {
        dataset: body.dataset,
        name: body.name,
        contentType: body.contentType,
        sha256: body.sha256,
        key: body.key,
        time,
        entities,
        tags,
        source: provenance,
        text,
        dataJson,
      },
      { signal }
    );
  }

  /** The bytes of a record's object; objects over 32 MiB need a range. */
  async readObject(
    name: string,
    key: string,
    options: LakeObjectReadOptions = {}
  ): Promise<LakeObjectContent> {
    this.client._requireAuth();
    const response = await this.client._v2Fetch(
      'GET',
      v2Path`/me/datasets/${name}/objects/${key}/content`,
      { range: options.range, signal: options.signal }
    );
    return {
      data: await response.arrayBuffer(),
      contentType:
        response.headers.get('content-type') ?? 'application/octet-stream',
      contentRange: response.headers.get('content-range'),
    };
  }
}

/**
 * Sends source to a resumable object storage session in Content-Range chunks.
 * After a failed request it asks storage how much it holds (an empty PUT
 * whose Content-Range names only the total size, answered 308 with a Range
 * header) and resumes from there.
 */
async function sendChunks(
  url: string,
  source: LakeUploadSource,
  options: LakeUploadOptions
): Promise<void> {
  const doFetch = options.fetch ?? globalThis.fetch;
  const chunkSize = options.chunkSize ?? 16 << 20;
  if (chunkSize <= 0 || chunkSize % UPLOAD_QUANTUM !== 0) {
    throw new Error('chunkSize must be a positive multiple of 256 KiB');
  }
  const retries = options.retries ?? 5;
  const size = source.size;
  let offset = 0;
  let failures = 0;
  const fail = async (why: string): Promise<void> => {
    failures++;
    if (failures > retries) {
      throw new Error(`direct upload failed at byte ${offset}: ${why}`);
    }
    await sleep(Math.min(500 * 2 ** (failures - 1), 8000), options.signal);
    const held = await committed(doFetch, url, size, options.signal).catch(
      () => offset
    );
    // Storage took the chunk though its answer was lost: that is progress.
    if (held > offset) failures = 0;
    offset = held;
  };
  while (offset < size) {
    const end = Math.min(offset + chunkSize, size);
    const data = await source.read(offset, end - offset);
    if (data.byteLength !== end - offset) {
      throw new Error(
        `the upload source returned ${data.byteLength} bytes at ${offset}, not ${end - offset}: did the file change?`
      );
    }
    let res: Response;
    try {
      res = await doFetch(url, {
        method: 'PUT',
        headers: { 'Content-Range': `bytes ${offset}-${end - 1}/${size}` },
        body: data as BodyInit,
        signal: options.signal,
      });
    } catch (err) {
      if (options.signal?.aborted) throw err;
      await fail(String(err));
      continue;
    }
    const answer = await res.text().catch(() => '');
    if (res.status === 200 || res.status === 201) {
      offset = size;
    } else if (res.status === 308) {
      const held = heldBytes(res);
      if (held <= offset) {
        // Storage kept nothing of this chunk: retry it, but not forever.
        offset = held;
        await fail(`storage holds ${held} bytes after a chunk`);
        continue;
      }
      offset = held;
      failures = 0;
    } else if (res.status === 408 || res.status === 429 || res.status >= 500) {
      await fail(`HTTP ${res.status} ${answer}`.trim());
      continue;
    } else {
      throw new Error(
        `object storage refused the upload (HTTP ${res.status}): ${answer}`
      );
    }
    options.onProgress?.(offset, size);
  }
}

/** The bytes a resumable session holds (size once it is complete). */
async function committed(
  doFetch: typeof fetch,
  url: string,
  size: number,
  signal?: AbortSignal
): Promise<number> {
  const res = await doFetch(url, {
    method: 'PUT',
    headers: { 'Content-Range': `bytes */${size}` },
    signal,
  });
  await res.text().catch(() => '');
  if (res.status === 200 || res.status === 201) return size;
  if (res.status === 308) return heldBytes(res);
  throw new Error(`upload status check answered HTTP ${res.status}`);
}

function heldBytes(res: Response): number {
  const m = /bytes=0-(\d+)/.exec(res.headers.get('range') ?? '');
  return m ? Number(m[1]) + 1 : 0;
}

function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(signal.reason);
    const onAbort = () => {
      clearTimeout(t);
      reject(signal!.reason);
    };
    const t = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

function toBase64(content: Uint8Array | ArrayBuffer | string): string {
  const bytes =
    typeof content === 'string'
      ? new TextEncoder().encode(content)
      : content instanceof Uint8Array
        ? content
        : new Uint8Array(content);
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}
