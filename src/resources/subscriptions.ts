import type { AlvaClient } from '../client.js';
import { AlvaError } from '../error.js';
import {
  collectAll,
  v2Path,
  type Schema,
  type V2Query,
} from '../platformApi.js';

export interface SubscriptionWriteOptions {
  /** Idempotency-Key of the write; a new UUID when omitted. */
  idempotencyKey?: string;
}

export interface FeedSubscribeOptions extends SubscriptionWriteOptions {
  /** The Alva Channel ID the alerts go to; the Agent channel when absent. */
  channelId?: string;
}

/** The automation whose alerts `unsubscribeFeed` stopped. */
export interface FeedUnsubscribed {
  automationId: string;
}

/**
 * Playbook follows and automation alert subscriptions.
 *
 * Three DISTINCT concepts share the word "subscribe" in the product; this
 * resource touches the first two and never the third:
 *
 *   - **follow** — the social relation ("Subscribed Playbooks" in the UI):
 *     `followPlaybook`, `unfollowPlaybook`, `follows`.
 *   - **alerts** — push/notification opt-ins, one NotificationSubscription
 *     per automation and destination: `list`, `subscribeBatch`,
 *     `unsubscribe`, `unsubscribeBatch`.
 *   - **purchase** — paid playbook access / the SaaS plan. NOT this resource.
 *
 * One feed's alerts by its owner and name: `subscribeFeed`,
 * `unsubscribeFeed`.
 */
export class SubscriptionsResource {
  constructor(private client: AlvaClient) {}

  /** Follows a Playbook; alerts are independent. Idempotent. */
  async followPlaybook(
    playbookId: string,
    options: SubscriptionWriteOptions = {}
  ): Promise<Schema<'PlaybookFollow'>> {
    this.client._requireAuth();
    return this.client._v2Request('POST', '/me/followed-playbooks', {
      body: { playbookId },
      idempotencyKey: options.idempotencyKey,
    });
  }

  /** Unfollows a Playbook without changing its alerts. Idempotent. */
  async unfollowPlaybook(
    playbookId: string
  ): Promise<Schema<'PlaybookFollow'>> {
    this.client._requireAuth();
    return this.client._v2Request(
      'DELETE',
      v2Path`/me/followed-playbooks/${playbookId}`
    );
  }

  /** One page of the Playbooks the caller follows. */
  async follows(
    query: V2Query<'/me/followed-playbooks', 'get'> = {}
  ): Promise<Schema<'FollowedPlaybookList'>> {
    this.client._requireAuth();
    return this.client._v2Request('GET', '/me/followed-playbooks', { query });
  }

  /** One page of the caller's alert subscriptions. */
  async list(
    query: V2Query<'/me/notification-subscriptions', 'get'> = {}
  ): Promise<Schema<'NotificationSubscriptionList'>> {
    this.client._requireAuth();
    return this.client._v2Request('GET', '/me/notification-subscriptions', {
      query,
    });
  }

  /**
   * Enables alerts of automations (at most 100) on one Alva channel, the
   * Agent channel when `channelId` is absent. Atomic.
   */
  async subscribeBatch(
    body: Schema<'Subscription'>,
    options: SubscriptionWriteOptions = {}
  ): Promise<Schema<'SubscribeResponse'>> {
    this.client._requireAuth();
    return this.client._v2Request('POST', '/me/notification-subscriptions', {
      body,
      idempotencyKey: options.idempotencyKey,
    });
  }

  /** Removes one alert destination. */
  async unsubscribe(
    notificationSubscriptionId: string
  ): Promise<Schema<'Removed'>> {
    this.client._requireAuth();
    return this.client._v2Request(
      'DELETE',
      v2Path`/me/notification-subscriptions/${notificationSubscriptionId}`
    );
  }

  /**
   * Enables the alerts of the automation its owner and name identify
   * (`automation.getByName`, which the caller must be able to read) on one
   * Alva channel, the Agent channel when `channelId` is absent.
   */
  async subscribeFeed(
    owner: string,
    name: string,
    options: FeedSubscribeOptions = {}
  ): Promise<Schema<'SubscribeResponse'>> {
    const { channelId, idempotencyKey } = options;
    const automation = await this.client.automation.getByName(owner, name);
    const automationIds = [automation.id];
    return this.subscribeBatch(
      channelId === undefined
        ? { automationIds }
        : { automationIds, channelId },
      { idempotencyKey }
    );
  }

  /**
   * Stops the alerts of the automation its owner and name identify, on every
   * channel; nothing to stop is no error. An automation the caller can no
   * longer read (by-name answers NOT_FOUND or PERMISSION_DENIED) is found
   * among the caller's subscriptions by its name, as the one automation of
   * that name the caller cannot read: a readable one is another owner's. None
   * is NOT_FOUND and several are INVALID_ARGUMENT (with their
   * `details.automationIds`); remove those, and a deleted automation's
   * subscriptions, which carry no name, by Automation ID.
   */
  async unsubscribeFeed(
    owner: string,
    name: string
  ): Promise<FeedUnsubscribed> {
    const automationId = await this.subscribedAutomationId(owner, name);
    await this.unsubscribeAutomation(automationId);
    return { automationId };
  }

  /** Stops an automation's alerts on every channel; nothing to stop is no error. */
  async unsubscribeAutomation(
    automationId: string
  ): Promise<Record<string, never>> {
    this.client._requireAuth();
    return this.client._v2Request('DELETE', '/me/notification-subscriptions', {
      query: { automationId },
    });
  }

  /**
   * Disables the alerts of automations on every channel: removes each of
   * their subscriptions and returns them. An automation without one
   * removes nothing.
   */
  async unsubscribeBatch(
    automationIds: string[]
  ): Promise<Schema<'Removed'>[]> {
    this.client._requireAuth();
    const wanted = new Set(automationIds);
    const subscriptions = await collectAll(
      this.client._v2Pages<Schema<'NotificationSubscription'>>(
        '/me/notification-subscriptions',
        { pageSize: 200 }
      )
    );
    const removed: Schema<'Removed'>[] = [];
    for (const s of subscriptions) {
      if (wanted.has(s.automationId))
        removed.push(await this.unsubscribe(s.id));
    }
    return removed;
  }

  /** The ID of the automation `unsubscribeFeed` names (see there). */
  private async subscribedAutomationId(
    owner: string,
    name: string
  ): Promise<string> {
    let refusal: unknown;
    try {
      return (await this.client.automation.getByName(owner, name)).id;
    } catch (error) {
      if (!isReadRefusal(error)) throw error;
      refusal = error;
    }
    const named = new Set<string>();
    for await (const page of this.client._v2Pages<
      Schema<'NotificationSubscription'>
    >('/me/notification-subscriptions', { pageSize: 200 })) {
      for (const s of page.items) {
        if (s.automationName === name) named.add(s.automationId);
      }
    }
    // One at a time: usually one or two, and a failed read must fail the
    // call at once, not leave sibling reads retrying.
    const unreadable: string[] = [];
    for (const automationId of named) {
      if (await this.cannotRead(automationId)) unreadable.push(automationId);
    }
    if (unreadable.length === 1) return unreadable[0]!;
    const target = `${owner}/${name}`;
    const error =
      unreadable.length === 0
        ? new AlvaError(
            'NOT_FOUND',
            `${target} names no automation you can read, and none of your alert subscriptions is of an automation named ${JSON.stringify(name)} that you can no longer read. A deleted automation's subscriptions have no name: remove them by ID (alva alert disable --automation-ids <id>, IDs from alva alert list).`,
            404
          )
        : new AlvaError(
            'INVALID_ARGUMENT',
            `${target}: your alert subscriptions are of several automations named ${JSON.stringify(name)} that you can no longer read (${unreadable.join(', ')}); remove one by ID (alva alert disable --automation-ids <id>).`,
            400,
            { automationIds: unreadable }
          );
    error.cause = refusal;
    throw error;
  }

  /** Whether the caller can no longer read an automation (it may be gone). */
  private async cannotRead(automationId: string): Promise<boolean> {
    try {
      await this.client.automation.inspect(automationId);
      return false;
    } catch (error) {
      if (isReadRefusal(error)) return true;
      throw error;
    }
  }
}

/** An automation read refused because the caller may not read it, or it is gone. */
function isReadRefusal(error: unknown): boolean {
  return (
    error instanceof AlvaError &&
    ((error.status === 404 && error.code === 'NOT_FOUND') ||
      (error.status === 403 && error.code === 'PERMISSION_DENIED'))
  );
}
