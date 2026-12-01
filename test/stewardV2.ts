import type { Schema } from '../src/platformApi.js';
import { v2 } from './v2Schema.js';

// /api/v2 fixtures of the push steward routes, each checked against its
// schema in the contract.

export const INBOX =
  '/alva/home/alice/agents/steward-9/.pi/agent/sessions/main.inbox.jsonl';
export const DELIVERY = 'steward_delivery_001xg';
export const DIGEST = 'digest_0abc';

export function aHeldDelivery(
  overrides: Partial<Schema<'StewardHeldDelivery'>> = {}
): Schema<'StewardHeldDelivery'> {
  return v2('StewardHeldDelivery', {
    id: DELIVERY,
    feedEntryId: 'feed_post_0f1',
    source: {
      kind: 'THESIS_FEED',
      automationId: null,
      assetId: null,
      thesisId: 'thesis_09',
    },
    decisionReason: 'routing judgment',
    consumedAt: '2026-09-16T07:33:59.123Z',
    alertSnapshot: JSON.stringify({
      kind: 'alert',
      body_md: 'Original evidence\n原始正文',
    }),
    category: 'thesis_signal',
    ...overrides,
  });
}

export function aHeldPage(
  items: Schema<'StewardHeldDelivery'>[],
  nextPageToken: string | null = null,
  window: { windowStartsAt: string; windowEndsAt: string } = {
    windowStartsAt: '2026-09-15T13:00:00Z',
    windowEndsAt: '2026-09-16T13:00:00Z',
  }
): Schema<'StewardHeldDeliveryList'> {
  return v2('StewardHeldDeliveryList', { items, nextPageToken, ...window });
}

export function aDigestRun(
  overrides: Partial<Schema<'StewardDigestRun'>> = {}
): Schema<'StewardDigestRun'> {
  return v2('StewardDigestRun', {
    id: DIGEST,
    state: 'RUNNING',
    scheduleId: 'schedule-1',
    scheduleVersion: 3,
    occurrenceIndex: 7,
    windowStartsAt: '2026-09-15T13:00:00Z',
    windowEndsAt: '2026-09-16T13:00:00Z',
    scanCompletedAt: null,
    bodySha256: null,
    coverageSha256: null,
    channelMessageId: null,
    attempts: 1,
    lastError: null,
    startedAt: '2026-09-16T13:00:01Z',
    completedAt: null,
    sendUncertainAt: null,
    ...overrides,
  });
}
