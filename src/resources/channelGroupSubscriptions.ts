import type { AlvaClient } from '../client.js';
import { v2Path, type Schema, type V2Query } from '../platformApi.js';

export interface GroupSubscriptionWriteOptions {
  /** Idempotency-Key of the subscribe; a new UUID when omitted. */
  idempotencyKey?: string;
}

/**
 * External IM groups (Telegram, Discord, Slack) attached to a GROUP Session:
 * the feed alerts pushed to the group, and its buffered chat. Only the
 * group's binding owner reads its state; a change is applied only when the
 * caller is the group's Alva admin, else it answers `applied: false` with
 * the reason. Group guests are refused (INSUFFICIENT_PERMISSION). A sandbox
 * finds its Session ID with `client.user.originSession()`.
 */
export class ChannelGroupSubscriptionsResource {
  constructor(private client: AlvaClient) {}

  /** The group of a Session: its admin, the caller's role and its alert subscriptions. */
  async groupChat(sessionId: string): Promise<Schema<'GroupChat'>> {
    this.client._requireAuth();
    return this.client._v2Request(
      'GET',
      v2Path`/sessions/${sessionId}/group-chat`
    );
  }

  /** Pushes an Automation's alerts to the Session's group. */
  async subscribe(
    sessionId: string,
    automationId: string,
    options: GroupSubscriptionWriteOptions = {}
  ): Promise<Schema<'GroupSubscriptionChange'>> {
    this.client._requireAuth();
    return this.client._v2Request(
      'POST',
      v2Path`/sessions/${sessionId}/group-subscriptions`,
      { body: { automationId }, idempotencyKey: options.idempotencyKey }
    );
  }

  /** Stops pushing an Automation's alerts to the Session's group. */
  async unsubscribe(
    sessionId: string,
    automationId: string
  ): Promise<Schema<'GroupSubscriptionChange'>> {
    this.client._requireAuth();
    return this.client._v2Request(
      'DELETE',
      v2Path`/sessions/${sessionId}/group-subscriptions/${automationId}`
    );
  }

  /**
   * A group's buffered chat messages between `from` and `to` (RFC 3339),
   * for the group-chat digest automation. The caller
   * must be that group's Alva admin (a digest feed runs as that admin). Each
   * message carries a `permalink` back to the original message.
   */
  async getGroupChatHistory(
    query: V2Query<'/group-chat-history', 'get'>
  ): Promise<Schema<'GroupChatHistory'>> {
    this.client._requireAuth();
    return this.client._v2Request('GET', '/group-chat-history', { query });
  }
}
