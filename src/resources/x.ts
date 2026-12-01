import type { AlvaClient } from '../client.js';
import type { Schema, V2Query } from '../platformApi.js';

/** Read-only access to the current user's connected X account. X tokens stay in Backend. */
export class XResource {
  constructor(private client: AlvaClient) {}

  /** Local credential state, not live verification with X. */
  async status(): Promise<Schema<'XConnection'>> {
    this.client._requireAuth();
    return this.client._v2Request('GET', '/me/x-connection');
  }

  /** One live page of the accounts the user follows on X. */
  async following(
    query: V2Query<'/me/x-following', 'get'> = {}
  ): Promise<Schema<'XAccountList'>> {
    this.client._requireAuth();
    return this.client._v2Request('GET', '/me/x-following', { query });
  }

  /**
   * One page of the user's source pool: X accounts from their synced X
   * follows or added by them, each screened and reviewed once. Every Thesis
   * of theirs with "my sources" on reads the SELECTED ones.
   */
  async sources(
    query: V2Query<'/me/signal-sources', 'get'> = {}
  ): Promise<Schema<'SourcePoolEntryList'>> {
    this.client._requireAuth();
    return this.client._v2Request('GET', '/me/signal-sources', { query });
  }

  /** Selected and pending counts of the pool, and how its follow sync stands. */
  async sourcesSummary(): Promise<Schema<'SignalSourceSummary'>> {
    this.client._requireAuth();
    return this.client._v2Request('GET', '/me/signal-sources/summary');
  }

  /** Up to 20 X accounts for a handle, an X profile link or a name. */
  async searchSources(
    q: string
  ): Promise<Schema<'SearchSignalSourcesResponse'>> {
    this.client._requireAuth();
    return this.client._v2Request('GET', '/me/signal-sources/search', {
      query: { q },
    });
  }

  /**
   * Adds one X account to the pool, by handle or X account id. It is
   * screened and reviewed unless Worldline already watches it.
   */
  async addSource(
    body: Schema<'SignalSourceToAdd'>
  ): Promise<Schema<'SourcePoolEntry'>> {
    this.client._requireAuth();
    return this.client._v2Request('POST', '/me/signal-sources', { body });
  }

  /** Starts a sync of the user's X follows into the pool. */
  async syncSources(): Promise<Schema<'SyncSignalSourcesResponse'>> {
    this.client._requireAuth();
    return this.client._v2Request('POST', '/me/signal-sources/sync');
  }

  /** One live page of the user's own posts on X. */
  async posts(
    query: V2Query<'/me/x-posts', 'get'> = {}
  ): Promise<Schema<'XPostList'>> {
    this.client._requireAuth();
    return this.client._v2Request('GET', '/me/x-posts', { query });
  }
}
