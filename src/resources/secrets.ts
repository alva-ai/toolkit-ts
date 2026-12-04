import type { AlvaClient } from '../client.js';
import { AlvaError } from '../error.js';
import { v2Path, type Schema, type V2Query } from '../platformApi.js';

export interface SecretWriteOptions {
  /** Idempotency-Key of the write; a new UUID when omitted. */
  idempotencyKey?: string;
}

/** A secret's metadata and its value. */
export type SecretWithValue = Schema<'Secret'> & Schema<'SecretValue'>;

/**
 * The caller's secrets. /api/v2 returns metadata (`Secret`); a value only to
 * an execution token (`value`, `getByName`).
 */
export class SecretsResource {
  constructor(private client: AlvaClient) {}

  /** Stores a new secret; refused when the name exists. */
  async create(
    params: { name: string; value: string },
    options: SecretWriteOptions = {}
  ): Promise<Schema<'Secret'>> {
    return this.set({ ...params, mustExist: false }, options);
  }

  /** Replaces the value of an existing secret; refused when there is none. */
  async update(
    params: { name: string; value: string },
    options: SecretWriteOptions = {}
  ): Promise<Schema<'Secret'>> {
    return this.set({ ...params, mustExist: true }, options);
  }

  /** One page of the caller's secrets. */
  async list(
    query: V2Query<'/me/secrets', 'get'> = {}
  ): Promise<Schema<'SecretList'>> {
    this.client._requireAuth();
    return this.client._v2Request('GET', '/me/secrets', { query });
  }

  /**
   * One secret's value. Only an execution token reads it (a sandbox run's
   * route or the jagent host); a session or an API key gets 403
   * CREDENTIAL_NOT_ACCEPTED, and a platform-managed name is NOT_FOUND.
   */
  async value(secretId: string): Promise<Schema<'SecretValue'>> {
    this.client._requireAuth();
    return this.client._v2Request('GET', v2Path`/me/secrets/${secretId}/value`);
  }

  /**
   * A secret's metadata and value, by name. The value comes from /api/v2
   * (`value`) under an execution. An API key or a session always gets 403
   * CREDENTIAL_NOT_ACCEPTED there, so /api/v1 (`client.v1.secrets.get`)
   * decides: its error is thrown as it is (API_KEY_SCOPE_DENIED, NOT_FOUND,
   * 429, 5xx), with the /api/v2 refusal as its `cause`. In keyless mode
   * (`client.brokered`) there is no fallback: the run's route sends only the
   * execution token, which /api/v1 refuses. Any other /api/v2 failure is
   * thrown as it is, and a name the caller has no secret of is NOT_FOUND.
   */
  async getByName(name: string): Promise<SecretWithValue> {
    const secret = await this.find(name);
    try {
      return { ...secret, ...(await this.value(secret.id)) };
    } catch (error) {
      if (
        this.client.brokered ||
        !(error instanceof AlvaError) ||
        error.status !== 403 ||
        error.code !== 'CREDENTIAL_NOT_ACCEPTED'
      ) {
        throw error;
      }
      try {
        const legacy = await this.client.v1.secrets.get({ name });
        return { ...secret, value: legacy.value };
      } catch (fallbackError) {
        if (fallbackError instanceof Error && fallbackError.cause === undefined)
          fallbackError.cause = error;
        throw fallbackError;
      }
    }
  }

  /** Deletes a secret by its ID. */
  async delete(secretId: string): Promise<Schema<'Deleted'>> {
    this.client._requireAuth();
    return this.client._v2Request('DELETE', v2Path`/me/secrets/${secretId}`);
  }

  /** The caller's secret named `name`, read page by page; NOT_FOUND when none. */
  private async find(name: string): Promise<Schema<'Secret'>> {
    this.client._requireAuth();
    for await (const page of this.client._v2Pages<Schema<'Secret'>>(
      '/me/secrets',
      { pageSize: 200 }
    )) {
      const secret = page.items.find((item) => item.name === name);
      if (secret) return secret;
    }
    throw new AlvaError(
      'NOT_FOUND',
      `secret ${JSON.stringify(name)} not found`,
      404
    );
  }

  private async set(
    body: Schema<'SetSecretRequest'>,
    options: SecretWriteOptions
  ): Promise<Schema<'Secret'>> {
    this.client._requireAuth();
    return this.client._v2Request('POST', '/me/secrets', {
      body,
      idempotencyKey: options.idempotencyKey,
    });
  }
}
