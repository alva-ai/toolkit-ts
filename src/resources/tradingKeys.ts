import type { AlvaClient } from '../client.js';
import { AlvaError } from '../error.js';
import { collectAll, v2Path, type Page, type Schema } from '../platformApi.js';

// Hosted trading in alxd (the secure zone) with a trading key the user
// authorized with a passkey: the REST routes of alva-ai/alxd#19 ("CLI
// （agent）：REST /api/v2"). The gateway authenticates the run, derives the
// key's holder from the run's execution token (cronjob.<id> for a scheduled
// task, sandbox for the user's own conversations in their own sandbox:
// mono-meta docs/changelogs/2026-12-20-conversational-trading.md, D1), and
// forwards to alxd, which enforces the key's limits on every order. IDs are
// opaque /api/v2 Node IDs and times RFC 3339.
//
// The spellings are #19's ("资源写法和 GraphQL 一致"): keys, positions and
// orders have the field names and UPPER-case enum values of GraphQL's
// TradingKey and TradingOrder (ALVA_AGENT, BUY, OPEN, FILLED), and name
// other objects by `<name>Id` Node IDs. Only the order itself (`order` in a
// request, `request` in an order) is a protojson TypedOrder (lowerCamelCase
// fields, the oneof case as the member, such as okxSpot, and enums by full
// name, such as SIDE_BUY); describe lists exactly those spellings, so an
// agent copies them as they are.
//
// The types are the gateway's /api/v2 contract (openapi/alva-platform-v2.json),
// except the typed order itself: the contract types it as any JSON value, so
// `order` (request and preview) and `request` (an order) use
// TradingTypedOrder, written from alxd's proto (alxd api/proto/alxd/v1/alxd.proto,
// TypedOrder).

/**
 * A holding the user handed to a key when signing it (alxd key document v2
 * `holdings`): the key's cumulative quantity of a pair in one account, which
 * became the key's open position (it is in `positions` too, with what the key
 * traded since). Spelled like TradingKeyPosition.
 */
export interface TradingKeyHolding {
  accountId: string;
  pair: string;
  quantity: string | null;
}

/**
 * A trading key this run holds: the fields of GraphQL's TradingKey, as
 * /api/v2 writes them. `holdings` is there once the gateway serves it (v2
 * keys; mono-meta docs/changelogs/2026-12-20-conversational-trading.md, D4).
 */
export type TradingKey = Schema<'TradingKey'> & {
  holdings?: TradingKeyHolding[];
};
/** A pair and its decimal quantity. */
export type TradingPairQuantity = Schema<'PairQuantity'>;
/** An instrument kind a key may trade (GraphQL's TradingInstrumentKind). */
export type TradingInstrumentKind = Schema<'TradingInstrumentKind'>;
/** What a key may do (GraphQL's TradingDirection). */
export type TradingDirection = Schema<'TradingDirection'>;
/** Who holds a key (GraphQL's TradingHolderType); UNKNOWN is a type this API does not know yet. */
export type TradingHolderType = Schema<'TradingHolderType'>;
/** Who holds a trading key: for a scheduled task, ALVA_AGENT cronjob.<id> with its automationId. */
export type TradingHolder = Schema<'TradingHolder'>;
/** What a key holds in one pair of one account (GraphQL's TradingKeyPosition). */
export type TradingKeyPosition = Schema<'TradingKeyPosition'>;
/** The live keys this run holds: one page (`nextPageToken` is always empty). */
export type TradingKeyList = Omit<Schema<'TradingKeyList'>, 'items'> & {
  items: TradingKey[];
};
/**
 * What a key may trade (alxd's DescribeTradingKeyResponse): its limits,
 * the USD available now, and for each of its accounts the typed orders alxd
 * accepts there, with the fields and values its policy leaves.
 */
export type TradingKeyDescription = Omit<
  Schema<'TradingKeyDescription'>,
  'key'
> & { key: TradingKey };
/** One account of a key and the orders alxd accepts on it. */
export type TradingKeyAccount = Schema<'TradingKeyAccount'>;
/**
 * One typed order as alxd accepts it from the key. Its typedOrderField, field
 * names and enum values are exactly the spellings an order takes.
 */
export type TradingOrderSchema = Schema<'TradingOrderSchema'>;
/** One field of a typed order. */
export type TradingOrderField = Schema<'TradingOrderField'>;
/** The side of an order (GraphQL's OrderSide). */
export type TradingOrderSide = Schema<'OrderSide'>;
/** Whether an order opens or closes exposure (GraphQL's TradingOrderEffect). */
export type TradingOrderEffect = Schema<'TradingOrderEffect'>;
/** Where an order is (GraphQL's TradingOrderStatus); UNKNOWN is a status this API does not know yet. */
export type TradingOrderStatus = Schema<'TradingOrderStatus'>;

/** The venue and product of a typed order (alxd's TypedOrder oneof). */
export type TradingTypedOrderCase =
  | 'alpacaEquity'
  | 'alpacaOption'
  | 'binanceSpot'
  | 'binancePerp'
  | 'binanceFuture'
  | 'hyperliquidSpot'
  | 'hyperliquidPerp'
  | 'okxSpot'
  | 'okxPerp'
  | 'okxFuture';

/**
 * The fields of one typed order, named exactly as describe names them:
 * decimals as strings, booleans as booleans, enums by a full name describe
 * lists (`{"side": "SIDE_BUY", "type": "ORDER_TYPE_LIMIT"}`).
 */
export type TradingOrderFields = Record<string, string | boolean>;

/** One typed order: exactly one member, named for its venue and product (`{okxSpot: {...}}`). */
export type TradingTypedOrder = {
  [C in TradingTypedOrderCase]: { [K in C]: TradingOrderFields } & {
    [K in Exclude<TradingTypedOrderCase, C>]?: never;
  };
}[TradingTypedOrderCase];

/** The body of a preview or an order: the account, and the order (required; its venue must be the account's). */
export type TradingOrderRequest = Omit<Schema<'NewTradingOrder'>, 'order'> & {
  order: TradingTypedOrder;
};

/** A stop on a position the key holds: exactly one of `stopPrice` and `remove`. */
export type TradingPositionStopRequest = {
  /** The pair as the key's `positions` name it. */
  pair: string;
} & (
  | { stopPrice: string; remove?: never }
  | { remove: true; stopPrice?: never }
);

/** The position after a stop change, its `stop` included. */
export type TradingPositionStopResult = Schema<'TradingKeyPosition'>;

/**
 * What admitting an order would do (alxd's PreviewOrderResponse); nothing is
 * recorded. `order` is the order as alxd would send it (sales made
 * reduce-only, the account set).
 */
export type TradingOrderPreview = Omit<
  Schema<'TradingOrderPreview'>,
  'order'
> & {
  order: TradingTypedOrder;
};

/**
 * An order a key sent: GraphQL's TradingOrder, with `keyId` and `accountId`
 * Node IDs and `request`, the order as alxd sent it, in protojson.
 */
export type TradingOrder = Omit<Schema<'TradingOrder'>, 'request'> & {
  request: TradingTypedOrder;
};

/** A key's orders, newest first: one page (`nextPageToken` is always empty). */
export type TradingOrderList = Page<TradingOrder>;

export interface TradingOrderListQuery {
  /** At most this many of the newest orders (default 100, at most 500). */
  pageSize?: number;
}

export interface TradingKeyWriteOptions {
  /**
   * Idempotency-Key of the placement or cancellation (required). Reuse it to
   * retry the same intended order: a retry returns the same order and never
   * places a second one. Use a new key for each new order; the same key with
   * a different order is refused (422, reason IDEMPOTENCY_KEY_REUSED).
   */
  idempotencyKey: string;
}

export interface TradingKeySelection {
  /** The key to use; when given, it is used as is. */
  keyId?: string;
  /** The account the call trades or reads, to choose among several keys. */
  accountId?: string;
}

/**
 * The call a trading-key error came from: its message says what to do next
 * for that call (a refused cancel must never lead to a new order), and an
 * error after the key is known carries it in `details.keyId`.
 */
type TradingKeyCall =
  | { op: 'list' }
  | { op: 'describe' | 'orders' | 'preview' | 'place'; keyId: string }
  | { op: 'stop'; keyId: string }
  | { op: 'order' | 'cancel'; keyId: string; orderId: string };

/** What an agent must do after a cancel of `orderId` failed, whatever the reason. */
function afterFailedCancel(keyId: string, orderId: string): string {
  return ` Never place a new order to replace a failed cancel: the order may still be open, or already filled. Read its status first (alva trading keys orders get --key-id ${keyId} --order-id ${orderId}); if that is refused too, tell the user the order may still be open.`;
}

/** What a refusal reason means for this call, in words an agent can act on; undefined for any other error. */
function explanation(
  reason: string,
  detail: string,
  call: TradingKeyCall
): string | undefined {
  const cancel =
    call.op === 'cancel' ? afterFailedCancel(call.keyId, call.orderId) : '';
  switch (reason) {
    case 'TRADING_KEY_NOT_FOUND':
      return `This run holds no such live trading key (${detail}): the user has not signed it yet, or it was revoked or expired. Place nothing with it. In a conversation, when this is the key a RequestTradingKey card named, it is not signed yet: remind the user to sign the card already shown, and call RequestTradingKey again only after that card's key expired or the user asks for a different plan (every call makes a new key, and two signed cards would be two keys); in a scheduled task, ask the user to authorize this task in the Alva web app or App, then run it again.${cancel}`;
    case 'TRADING_NOT_ALLOWED':
      return `Only a scheduled task running as its owner, or the user's own conversation with Alva (an Alva channel or an IM direct chat) in their own sandbox, can trade; this run cannot (${detail}). Group chats, run-as tasks and runs another account pays for cannot trade. Retrying does not help: tell the user.${cancel}`;
    case 'ORDER_REFUSED':
      switch (call.op) {
        case 'place':
          return `alxd refused the order: ${detail}. Nothing was placed. Fit the order to the key's limits and rules (describe), preview it, and place it with a new idempotency key.`;
        case 'preview':
          return `alxd would refuse this order: ${detail}. Nothing was placed. Using the key's limits and rules (describe), fix the order and preview it again.`;
        case 'stop':
          return `alxd refused the stop: ${detail}. The position's stop is unchanged. Read the position (alva trading keys describe --key-id ${call.keyId}, key.positions) and tell the user whether it has one.`;
        case 'cancel':
          return `alxd refused to cancel order ${call.orderId}: ${detail}.${cancel}`;
        default:
          return `alxd refused this read: ${detail}. Nothing was placed, changed or canceled; do not place or cancel an order because of it.`;
      }
    case 'IDEMPOTENCY_KEY_REUSED':
      switch (call.op) {
        case 'place':
          return `This idempotency key was already used for a different order (${detail}). An idempotency key names one intended order: reuse it only to retry that same order unchanged; for a new or changed order, use a new idempotency key.`;
        case 'cancel':
          return `This idempotency key was already used for a different request (${detail}). Cancel with a new idempotency key: cancelling again never takes effect twice.${cancel}`;
        default:
          return `This idempotency key was already used for a different request (${detail}). Nothing was placed or changed.`;
      }
    default:
      return undefined;
  }
}

const CROCKFORD_BASE32 = '0123456789abcdefghjkmnpqrstvwxyz';

/**
 * The /api/v2 ID of a trading key. The REST routes take TradingKey Node IDs
 * (`trading_key_0…`), while alxd's own key id (`tk_…`) is what
 * RequestTradingKey's card carries as `key_id`. An alxd id is encoded as
 * the gateway encodes it (alva-gateway pkg/v2/nodeid: "trading_key_0", then
 * the tuple tag 1, the uvarint length and the UTF-8 bytes, in lower-case
 * Crockford base32 without padding). Any other value is returned as it is.
 */
export function tradingKeyRestId(keyId: string): string {
  const id = keyId.trim();
  if (!/^tk_[A-Za-z0-9]{1,61}$/.test(id)) return keyId;
  const bytes = [1, id.length, ...new TextEncoder().encode(id)]; // length < 128: one uvarint byte
  let bits = 0;
  let value = 0;
  let out = '';
  for (const byte of bytes) {
    value = ((value << 8) | byte) & 0xffff;
    bits += 8;
    while (bits >= 5) {
      out += CROCKFORD_BASE32[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) out += CROCKFORD_BASE32[(value << (5 - bits)) & 31];
  return `trading_key_0${out}`;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * The error of a trading-key call: with what its refusal reason means for
 * that call, and with the key's ID in `details.keyId` once the key is known.
 */
function refusal(error: unknown, call: TradingKeyCall): unknown {
  if (!(error instanceof AlvaError)) return error;
  const keyId =
    'keyId' in call && typeof call.keyId === 'string' && call.keyId !== ''
      ? call.keyId
      : undefined;
  const message =
    error.reason === undefined
      ? undefined
      : explanation(error.reason, error.message, call);
  if (message === undefined && keyId === undefined) return error;
  const details =
    keyId === undefined
      ? error.details
      : isRecord(error.details)
        ? { ...error.details, keyId }
        : error.details === undefined
          ? { keyId }
          : { keyId, details: error.details };
  const explained = new AlvaError(
    error.code,
    message ?? error.message,
    error.status,
    details,
    {
      reason: error.reason,
      type: error.type,
      requiredPermission: error.requiredPermission,
      invalidParams: error.invalidParams,
      retryAfter: error.retryAfter,
    }
  );
  explained.cause = error;
  return explained;
}

/**
 * Runs a trading-key call inside its error boundary: anything `request`
 * throws, its own checks (auth, path segments, idempotency key) included,
 * comes out explained and, once the key is known, with `details.keyId`.
 */
async function explained<T>(
  call: TradingKeyCall,
  request: () => Promise<T>
): Promise<T> {
  try {
    return await request();
  } catch (error) {
    throw refusal(error, call);
  }
}

function requireIdempotencyKey(
  options: TradingKeyWriteOptions | undefined,
  what: string
): string {
  const key = options?.idempotencyKey;
  if (typeof key !== 'string' || key === '') {
    throw new AlvaError(
      'INVALID_ARGUMENT',
      `${what} needs an idempotency key: reuse one key to retry the same intended order, and use a new key for a new order.`,
      400,
      undefined,
      {
        reason: 'IDEMPOTENCY_KEY_REQUIRED',
        invalidParams: [{ name: 'Idempotency-Key', reason: 'required' }],
      }
    );
  }
  return key;
}

/**
 * The key a write names: placing and cancelling never choose one (alxd#19),
 * since alxd dedupes an order per key and a retry on another key could
 * place it twice.
 */
function requireKeyId(keyId: unknown, what: string): string {
  if (typeof keyId !== 'string' || keyId.trim() === '') {
    throw new AlvaError(
      'INVALID_ARGUMENT',
      `${what} needs the keyId of the trading key: take it from describe (key.id), save it with the idempotency key, and pass both on every retry.`,
      400,
      undefined,
      { invalidParams: [{ name: 'keyId', reason: 'required' }] }
    );
  }
  return keyId;
}

/** One key as a candidate in a selection error. */
function candidate(key: TradingKey): {
  id: string;
  accounts: string[];
  expiresAt: string | null;
} {
  return { id: key.id, accounts: key.accounts, expiresAt: key.expiresAt };
}

function candidateText(keys: readonly TradingKey[]): string {
  return keys
    .map(
      (k) =>
        `${k.id} (accounts ${k.accounts.join(', ') || 'none'}; expires ${k.expiresAt ?? 'unknown'})`
    )
    .join('; ');
}

/**
 * The key a call uses when it names none (alxd#19): the only key this run
 * holds; else, among several, the only one whose accounts include
 * `accountId`. Anything else is refused with the candidates in
 * `details.candidates` ({id, accounts, expiresAt}): no key is
 * TRADING_KEY_NOT_FOUND, no key of the account NOT_FOUND, and several keys
 * INVALID_ARGUMENT.
 */
export function selectTradingKey(
  keys: readonly TradingKey[],
  accountId?: string
): TradingKey {
  if (keys.length === 0) {
    throw new AlvaError(
      'NOT_FOUND',
      'This run holds no live trading key: the user has not signed one for it, or its key was revoked or expired. In a conversation, if a RequestTradingKey card you showed is still unsigned and unexpired, remind the user to sign it; otherwise ask for a key for the plan with RequestTradingKey; in a scheduled task, ask the user to authorize this task in the Alva web app or App, then run it again.',
      404,
      { candidates: [] },
      { reason: 'TRADING_KEY_NOT_FOUND' }
    );
  }
  if (keys.length === 1) return keys[0]!;
  const all = keys.map(candidate);
  if (accountId === undefined) {
    throw new AlvaError(
      'INVALID_ARGUMENT',
      `This run holds ${keys.length} trading keys: ${candidateText(keys)}. Name the key (--key-id) or the account to trade (--account-id).`,
      400,
      { candidates: all }
    );
  }
  const covering = keys.filter((k) => k.accounts.includes(accountId));
  if (covering.length === 1) return covering[0]!;
  if (covering.length === 0) {
    throw new AlvaError(
      'NOT_FOUND',
      `None of this run's ${keys.length} trading keys covers account ${accountId}: ${candidateText(keys)}. Use an account a key covers, or ask the user to authorize a key covering it (in a conversation, with RequestTradingKey, unless a card you showed for it is still unsigned and unexpired: then remind the user to sign that card; for a scheduled task, in the Alva web app or App).`,
      404,
      { candidates: all }
    );
  }
  throw new AlvaError(
    'INVALID_ARGUMENT',
    `${covering.length} of this run's trading keys cover account ${accountId}: ${candidateText(covering)}. Name one (--key-id); if the task should hold only one, ask the user to revoke the others in the Alva web app.`,
    400,
    { candidates: covering.map(candidate) }
  );
}

/**
 * Trading with a key the user authorized with a passkey (alva-ai/alxd#19).
 * Only a scheduled task running as its owner, and the user's own
 * conversations in their own sandbox, can use these: any other caller (a
 * group chat, a run-as task) is refused with TRADING_NOT_ALLOWED. alxd checks
 * every order against the key's accounts, instruments, direction, funding
 * and expiry; describe() says what the key may trade. Errors with reason
 * TRADING_KEY_NOT_FOUND (404), TRADING_NOT_ALLOWED (403), ORDER_REFUSED (409)
 * and IDEMPOTENCY_KEY_REUSED (422) say what they mean for the call that failed
 * (a failed cancel says to read the order, never to place a new one) and
 * keep the gateway's detail. Every error of a call given a key, its own
 * checks included, carries the key in `details.keyId`. placeOrder and
 * cancelOrder require the keyId and never choose one; select() is for
 * reads and previews.
 */
export class TradingKeysResource {
  constructor(private client: AlvaClient) {}

  /** The live keys this run holds (one page). */
  async list(): Promise<TradingKeyList> {
    return explained({ op: 'list' }, () => {
      this.client._requireAuth();
      return this.client._v2Request<TradingKeyList>('GET', '/me/trading-keys');
    });
  }

  /**
   * The ID of the key to use for a read or a preview: `keyId` when given,
   * else the one key selectTradingKey chooses from every key this run holds.
   * placeOrder and cancelOrder never choose: pass them the keyId you saved.
   */
  async select(selection: TradingKeySelection = {}): Promise<string> {
    if (selection.keyId !== undefined) return selection.keyId;
    const keys = await explained({ op: 'list' }, () => {
      this.client._requireAuth();
      return collectAll(this.client._v2Pages<TradingKey>('/me/trading-keys'));
    });
    return selectTradingKey(keys, selection.accountId).id;
  }

  /** What the key may trade: limits, available USD, each account's order fields and values, and rules. */
  async describe(keyId: string): Promise<TradingKeyDescription> {
    return explained({ op: 'describe', keyId }, () => {
      this.client._requireAuth();
      return this.client._v2Request<TradingKeyDescription>(
        'GET',
        v2Path`/me/trading-keys/${keyId}`
      );
    });
  }

  /**
   * Runs an order through alxd's admission without placing it; nothing is
   * recorded. The route is safe: the gateway ignores the Idempotency-Key the
   * transport sends with every POST.
   */
  async previewOrder(
    keyId: string,
    body: TradingOrderRequest
  ): Promise<TradingOrderPreview> {
    return explained({ op: 'preview', keyId }, () => {
      this.client._requireAuth();
      return this.client._v2Request<TradingOrderPreview>(
        'POST',
        v2Path`/me/trading-keys/${keyId}/order-previews`,
        { body }
      );
    });
  }

  /**
   * Places an order with the key named by `keyId`, which is required and
   * never chosen for you: save it with the idempotency key before placing
   * and pass both on every retry. alxd admits the order against the key's
   * limits and sends it once per key and idempotency key (see
   * TradingKeyWriteOptions).
   */
  async placeOrder(
    keyId: string,
    body: TradingOrderRequest,
    options: TradingKeyWriteOptions
  ): Promise<TradingOrder> {
    return explained({ op: 'place', keyId }, () => {
      requireKeyId(keyId, 'placeOrder');
      const idempotencyKey = requireIdempotencyKey(options, 'placeOrder');
      this.client._requireAuth();
      return this.client._v2Request<TradingOrder>(
        'POST',
        v2Path`/me/trading-keys/${keyId}/orders`,
        { body, idempotencyKey }
      );
    });
  }

  /**
   * Sets, moves or removes the stop on a position the key holds, and returns
   * the position. The venue confirms it later, and the old stop may rest until
   * then: a set is done once `stop.price` is the price asked for and
   * `stop.pending` is false, a removal once `stop` is null. A stop change has no request id at alxd, so a
   * late retry of an older change can undo a newer one: change one position's
   * stop one call at a time, and read the position after an unclear result.
   */
  async setPositionStop(
    keyId: string,
    accountId: string,
    body: TradingPositionStopRequest
  ): Promise<TradingPositionStopResult> {
    return explained({ op: 'stop', keyId }, () => {
      requireKeyId(keyId, 'setPositionStop');
      this.client._requireAuth();
      return this.client._v2Request<TradingPositionStopResult>(
        'POST',
        v2Path`/me/trading-keys/${keyId}/accounts/${accountId}/position-stop`,
        { body }
      );
    });
  }

  /** The key's newest orders, newest first (`pageSize`: default 100, at most 500). */
  async orders(
    keyId: string,
    query: TradingOrderListQuery = {}
  ): Promise<TradingOrderList> {
    return explained({ op: 'orders', keyId }, () => {
      this.client._requireAuth();
      return this.client._v2Request<TradingOrderList>(
        'GET',
        v2Path`/me/trading-keys/${keyId}/orders`,
        { query: { pageSize: query.pageSize } }
      );
    });
  }

  /** One order of the key. */
  async order(keyId: string, orderId: string): Promise<TradingOrder> {
    return explained({ op: 'order', keyId, orderId }, () => {
      this.client._requireAuth();
      return this.client._v2Request<TradingOrder>(
        'GET',
        v2Path`/me/trading-keys/${keyId}/orders/${orderId}`
      );
    });
  }

  /**
   * Cancels one of the key's orders and returns it; `keyId` is required and
   * never chosen for you. Cancelling again (a retry, or an order already
   * canceled) returns the order's current state.
   */
  async cancelOrder(
    keyId: string,
    orderId: string,
    options: TradingKeyWriteOptions
  ): Promise<TradingOrder> {
    return explained({ op: 'cancel', keyId, orderId }, () => {
      requireKeyId(keyId, 'cancelOrder');
      const idempotencyKey = requireIdempotencyKey(options, 'cancelOrder');
      this.client._requireAuth();
      return this.client._v2Request<TradingOrder>(
        'POST',
        v2Path`/me/trading-keys/${keyId}/orders/${orderId}/cancel`,
        { idempotencyKey }
      );
    });
  }
}
