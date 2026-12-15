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
