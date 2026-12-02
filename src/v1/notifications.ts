import type { AlvaClient } from '../client.js';
import type {
  FeedNotificationListResponse,
  NotificationListParams,
} from '../types.js';

/**
 * A feed's notification history by owner and name, on /api/v1 with the 0.x
 * types. Deprecated: `client.notifications.listFeed` does this on /api/v2.
 */
export class V1NotificationsResource {
  constructor(private client: AlvaClient) {}

  /**
   * List the caller's notification history for one feed
   * `(username, name)`. Authorization uses the backend's canonical Feed read
   * decision (owner, public, bundled paid access, Plan, or Access Group).
   */
  async listFeed(
    params: NotificationListParams
  ): Promise<FeedNotificationListResponse> {
    this.client._requireAuth();
    const path = `/api/v1/feed/${encodeURIComponent(params.username)}/${encodeURIComponent(params.name)}/notifications`;
    return this.client._request('GET', path, {
      query: buildQuery(params),
    }) as Promise<FeedNotificationListResponse>;
  }
}

function buildQuery(params: NotificationListParams): Record<string, string> {
  const q: Record<string, string> = {};
  if (params.channel) q.channel = params.channel;
  if (params.status) q.status = params.status;
  if (params.since_time !== undefined && params.since_time > 0) {
    q.since_time = String(params.since_time);
  }
  if (params.first !== undefined && params.first > 0) {
    q.first = String(params.first);
  }
  if (params.cursor) q.cursor = params.cursor;
  return q;
}
