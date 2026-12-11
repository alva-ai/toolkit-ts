/**
 * Thesis automation attachments on the 0.39 line, over /api/v2
 * (alva-gateway `pkg/v2/api/theses/automations.go`). Output is the v2 wire
 * as is, as main returns it, so a prompt written against one line reads the
 * other.
 *
 * Inputs can use the decimal automation IDs that the 0.39 feed commands
 * print. The client also supports decimal cronjob IDs for legacy servers.
 * v2 has no lookup by number for these IDs, so
 * v2IntID builds their v2 id with the gateway's frozen D16 encoding: the
 * prefix, `_0`, then base32 (0-9a-z without i l o u, no padding) of tag 0x00
 * and the number as a uvarint.
 */
import { AlvaError } from '../error.js';

/** One Thesis automation attachment as returned by /api/v2. */
export interface ThesisAutomation {
  thesisId: string;
  /** AUTOMATION for a feed. Legacy responses may use CRONJOB. */
  kind: 'AUTOMATION' | 'CRONJOB' | 'UNKNOWN';
  automationId: string | null;
  /** The feed's producer, or a standalone cronjob in a legacy response. */
  cronjobId: string | null;
  name: string;
  /** The cronjob's status; null without a cronjob. */
  status: 'ACTIVE' | 'PAUSED' | 'COMPLETED' | 'UNKNOWN' | null;
  /** Set when the Thesis or its Trader paused it. */
  pausedReason: 'THESIS_ARCHIVED' | 'TRADER_PAUSED' | null;
  /** RFC 3339. */
  attachedAt: string | null;
}

/** One page of attachments, oldest first. */
export interface ThesisAutomationList {
  items: ThesisAutomation[];
  nextPageToken: string | null;
}

const ALPHABET = '0123456789abcdefghjkmnpqrstvwxyz';
const MAX_SIGNED_INT64 = 9223372036854775807n;

/**
 * The v2 id of an Automation or Cronjob from its decimal id. A v2 id of the
 * same kind passes through for the gateway to check.
 */
export function v2IntID(
  kind: 'automation' | 'cronjob',
  value: string,
  field: string
): string {
  const v = value.trim();
  if (new RegExp(`^${kind}_0[${ALPHABET}]+$`).test(v)) return v;
  if (!/^[1-9]\d*$/.test(v) || BigInt(v) > MAX_SIGNED_INT64)
    throw new AlvaError(
      'INVALID_ARGUMENT',
      `${field} must be a ${kind} id: decimal or ${kind}_0...`,
      400
    );
  const bytes = [0x00];
  let n = BigInt(v);
  while (n >= 0x80n) {
    bytes.push(Number(n & 0x7fn) | 0x80);
    n >>= 7n;
  }
  bytes.push(Number(n));
  let out = '';
  let buffer = 0;
  let bits = 0;
  for (const b of bytes) {
    buffer = (buffer << 8) | b;
    bits += 8;
    while (bits >= 5) {
      out += ALPHABET[(buffer >> (bits - 5)) & 31];
      bits -= 5;
    }
    buffer &= (1 << bits) - 1;
  }
  if (bits > 0) out += ALPHABET[(buffer << (5 - bits)) & 31];
  return `${kind}_0${out}`;
}
