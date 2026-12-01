import type { AlvaClient } from '../client.js';
import { v2Path, type Schema, type V2Query } from '../platformApi.js';

export interface StewardWriteOptions {
  /**
   * Idempotency-Key of the write; a new UUID when omitted. A retry with the
   * same key replays the first answer, so a message or forwarded card is
   * posted once.
   */
  idempotencyKey?: string;
}

/** The steward a read names: its own Session Inbox path. */
export interface StewardInboxQuery {
  inboxPath: string;
}

/**
 * A push steward's reports (mono-meta #935) on /api/v2/steward. Every call
 * names the steward by its own Session Inbox path, which the host supplies
 * to the embedded `alva` tool; Backend resolves it to the caller's ready
 * steward binding and scopes every delivery to that binding's Channel.
 * Deliveries are named by their StewardDelivery ID (`steward_delivery_0…`,
 * as the held and pending deliveries carry it), Daily Brief runs by their
 * Digest ID (`digest_0…`).
 */
export class StewardResource {
  constructor(private client: AlvaClient) {}

  /** Records the steward's decision for one delivery; required before a forward or a message covers it. */
  async decide(
    deliveryId: string,
    body: Schema<'StewardDecisionBody'>
  ): Promise<Schema<'StewardDelivery'>> {
    this.client._requireAuth();
    return this.client._v2Request(
      'POST',
      v2Path`/steward/deliveries/${deliveryId}/decision`,
      { body }
    );
  }

  /** Re-posts an immediate delivery's original alert card to the steward's Channel. */
  async forward(
    deliveryId: string,
    body: Schema<'StewardInbox'>,
    options: StewardWriteOptions = {}
  ): Promise<Schema<'StewardForwardedDelivery'>> {
    this.client._requireAuth();
    return this.client._v2Request(
      'POST',
      v2Path`/steward/deliveries/${deliveryId}/forward`,
      { body, idempotencyKey: options.idempotencyKey }
    );
  }

  /**
   * Posts steward-authored Markdown to the steward's Channel; the deliveries
   * it covers are marked sent (none for a For-You-only Brief). Its briefKey
   * closes a legacy Daily Brief (recordBriefing).
   */
  async sendMessage(
    body: Schema<'StewardMessageBody'>,
    options: StewardWriteOptions = {}
  ): Promise<Schema<'StewardMessage'>> {
    this.client._requireAuth();
    return this.client._v2Request('POST', '/steward/messages', {
      body,
      idempotencyKey: options.idempotencyKey,
    });
  }

  /**
   * Records that a legacy Daily Brief covered deliveries, sent or reviewed
   * and left out: briefKey is the briefKey of the message that carried them,
   * or the digest_request's run id when nothing was sent.
   */
  async recordBriefing(
    body: Schema<'StewardBriefingBody'>
  ): Promise<Record<string, never>> {
    this.client._requireAuth();
    return this.client._v2Request('POST', '/steward/briefings', { body });
  }

  /**
   * One page of the deliveries held for the legacy Daily Brief. The first
   * page fixes the window (`from` and `to`, or Backend's defaults), which
   * every later page, read with the same query and its pageToken, keeps.
   */
  async heldDeliveries(
    query: V2Query<'/steward/held-deliveries', 'get'>
  ): Promise<Schema<'StewardHeldDeliveryList'>> {
    this.client._requireAuth();
    return this.client._v2Request('GET', '/steward/held-deliveries', {
      query,
    });
  }

  /** One durable Daily Brief run. */
  async digest(
    digestId: string,
    query: StewardInboxQuery
  ): Promise<Schema<'StewardDigestRun'>> {
    this.client._requireAuth();
    return this.client._v2Request('GET', v2Path`/steward/digests/${digestId}`, {
      query: { inboxPath: query.inboxPath },
    });
  }

  /** One page of a run's fixed-window alert coverage. */
  async digestPendingDeliveries(
    digestId: string,
    query: V2Query<'/steward/digests/{digestId}/pending-deliveries', 'get'>
  ): Promise<Schema<'StewardPendingDeliveryList'>> {
    this.client._requireAuth();
    return this.client._v2Request(
      'GET',
      v2Path`/steward/digests/${digestId}/pending-deliveries`,
      { query }
    );
  }

  /** A managed first run's immutable evidence. */
  async digestFirstContext(
    digestId: string,
    query: StewardInboxQuery
  ): Promise<Schema<'StewardFirstTodayContext'>> {
    this.client._requireAuth();
    return this.client._v2Request(
      'GET',
      v2Path`/steward/digests/${digestId}/first-context`,
      { query: { inboxPath: query.inboxPath } }
    );
  }

  /**
   * Publishes a reviewed run: its exact coverage and body, or no body to
   * close it intentionally empty. Each step is idempotent by the run, so a
   * retry resumes where an earlier attempt stopped; a finished run is
   * returned as it is.
   */
  async publishDigest(
    digestId: string,
    body: Schema<'StewardPublishBody'>,
    options: StewardWriteOptions = {}
  ): Promise<Schema<'StewardDigestRun'>> {
    this.client._requireAuth();
    return this.client._v2Request(
      'POST',
      v2Path`/steward/digests/${digestId}/publish`,
      { body, idempotencyKey: options.idempotencyKey }
    );
  }
}
