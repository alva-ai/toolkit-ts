// The Session ID of the IM group a sandbox runs for. /api/v2 names a Session
// by its ID (`session_0…`), while the sandbox holds the numeric origin
// session in ALVA_SESSION_ID. Until the sandbox is handed the Session ID
// itself, the group commands encode the number the way alva-gateway does
// (pkg/v2/nodeid, mirrored byte for byte by alva-backend internal/publicid):
// "<prefix>_0" and the key tuple in lowercase Crockford base32 without
// padding, an integer part being tag 0x00 and a uvarint. Only the Session
// of an integer key is built here; every other ID comes from the API.

const CROCKFORD = '0123456789abcdefghjkmnpqrstvwxyz';
const SESSION_ID = /^session_0[0-9a-hjkmnp-tv-z]+$/;
const POSITIVE_DECIMAL = /^[1-9][0-9]{0,18}$/;
const MAX_INT64 = 2n ** 63n - 1n;

function uvarint(value: bigint): number[] {
  const bytes: number[] = [];
  let rest = value;
  while (rest >= 0x80n) {
    bytes.push(Number(rest & 0x7fn) | 0x80);
    rest >>= 7n;
  }
  bytes.push(Number(rest));
  return bytes;
}

function base32(bytes: number[]): string {
  let out = '';
  let buffer = 0;
  let bits = 0;
  for (const byte of bytes) {
    buffer = (buffer << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      out += CROCKFORD[(buffer >> (bits - 5)) & 31];
      bits -= 5;
    }
    buffer &= (1 << bits) - 1;
  }
  if (bits > 0) out += CROCKFORD[(buffer << (5 - bits)) & 31];
  return out;
}

/** The ID of a key that is one positive int64 (`decimal`), with the type's prefix. */
export function encodeIntId(prefix: string, decimal: string): string {
  return `${prefix}_0${base32([0x00, ...uvarint(BigInt(decimal))])}`;
}

/**
 * The Session ID of ALVA_SESSION_ID: a Session ID as it is, a positive
 * int64 origin session encoded; undefined for anything else.
 */
export function groupSessionId(origin: string): string | undefined {
  if (SESSION_ID.test(origin)) return origin;
  if (!POSITIVE_DECIMAL.test(origin) || BigInt(origin) > MAX_INT64) {
    return undefined;
  }
  return encodeIntId('session', origin);
}
