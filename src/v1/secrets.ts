import type { AlvaClient } from '../client.js';
import type { Secret } from '../types.js';

/**
 * A secret's value for an API key or a session, on /api/v1 with its 0.x
 * shape: /api/v2 returns a value only to an execution token
 * (`client.secrets.getByName` reads either).
 */
export class V1SecretsResource {
  constructor(private client: AlvaClient) {}

  async get(params: { name: string }): Promise<Secret> {
    this.client._requireAuth();
    return this.client._request(
      'GET',
      `/api/v1/secrets/${encodeURIComponent(params.name)}`
    ) as Promise<Secret>;
  }
}
