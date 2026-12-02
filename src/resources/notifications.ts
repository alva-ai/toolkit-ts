import type { AlvaClient } from '../client.js';
import type { Schema, V2Query } from '../platformApi.js';

/** The filters and page of a delivery list, without the Automation. */
export type FeedDeliveryQuery = Omit<
  V2Query<'/me/notification-deliveries', 'get'>,
  'automationId'
>;

export class NotificationsResource {
  constructor(private client: AlvaClient) {}

  /**
   * One page of the notifications an automation delivered to the caller,
   * newest first. The caller needs read access to the automation's feed.
   */
  async list(
    query: V2Query<'/me/notification-deliveries', 'get'>
  ): Promise<Schema<'NotificationDeliveryList'>> {
    this.client._requireAuth();
    return this.client._v2Request('GET', '/me/notification-deliveries', {
      query,
    });
  }

  /**
   * `list` for the automation its owner and name identify
   * (`automation.getByName`), which the caller must be able to read.
   */
  async listFeed(
    owner: string,
    name: string,
    query: FeedDeliveryQuery = {}
  ): Promise<Schema<'NotificationDeliveryList'>> {
    const automation = await this.client.automation.getByName(owner, name);
    return this.list({ ...query, automationId: automation.id });
  }
}
