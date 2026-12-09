import type {
  TradingKey,
  TradingKeyDescription,
  TradingOrder,
  TradingOrderPreview,
  TradingTypedOrder,
} from '../src/resources/tradingKeys.js';

// Fixtures of the trading-key routes (alva-ai/alxd#19). The contract does
// not have these routes yet, so they are not in test/fixturesV2.test.ts;
// fakes serve them with fakeV2(..., { unpublished: true }).

export const KEY = 'trading_key_0a1';
export const OTHER_KEY = 'trading_key_0b2';
export const TRADING_ACCOUNT = 'trading_account_0a1';
export const OTHER_ACCOUNT = 'trading_account_0b2';
export const TRADING_ORDER = 'trading_order_0a1';

export const OKX_SPOT_ORDER: TradingTypedOrder = {
  okxSpot: {
    pair: 'OKX_SPOT_BTC_USDT',
    side: 'buy',
    type: 'limit',
    baseQty: '0.001',
    price: '60000',
  },
};

export function tradingKey(overrides: Partial<TradingKey> = {}): TradingKey {
  return {
    id: KEY,
    version: 1,
    holderType: 'alva_agent',
    holderId: 'cronjob.42',
    accounts: [TRADING_ACCOUNT],
    kinds: ['crypto_spot'],
    symbols: [],
    direction: 'buy_sell',
    allowShort: false,
    fundedUsd: '500',
    cash: '500',
    reserved: '0',
    sellQty: {},
    expiresAt: '2026-12-31T00:00:00Z',
    revokedAt: null,
    positions: [],
    ...overrides,
  };
}

export function description(): TradingKeyDescription {
  return {
    key: tradingKey(),
    availableUsd: '500',
    accounts: [
      {
        accountId: TRADING_ACCOUNT,
        venue: 'okx',
        externalAccount: 'main',
        tradable: true,
        reason: '',
        orders: [
          {
            product: 'spot',
            typedOrderField: 'okxSpot',
            message: 'alxt.okx.v1.SpotOrder',
            fields: [
              {
                name: 'pair',
                type: 'string',
                values: [],
                required: true,
                oneOf: '',
                role: 'order',
                help: 'canonical pair to trade',
              },
              {
                name: 'type',
                type: 'enum',
                values: ['market', 'limit'],
                required: true,
                oneOf: '',
                role: 'order',
                help: 'order type',
              },
            ],
          },
        ],
      },
    ],
    rules: ['limit and market orders only'],
  };
}

export function preview(): TradingOrderPreview {
  return {
    effect: 'open',
    quantity: '0.001',
    reserveUsd: '60',
    availableUsd: '500',
    order: OKX_SPOT_ORDER,
  };
}

export function tradingOrder(
  overrides: Partial<TradingOrder> = {}
): TradingOrder {
  return {
    id: TRADING_ORDER,
    keyId: KEY,
    accountId: TRADING_ACCOUNT,
    idempotencyKey: '6f1c5c3e-8f0a-5b7e-9d4b-2a1c3e5f7a9b',
    clientOrderId: 'alxd0a1',
    venueOrderId: '123',
    pair: 'OKX_SPOT_BTC_USDT',
    side: 'buy',
    effect: 'open',
    quantity: '0.001',
    reserve: '60',
    filledQty: '0',
    filledNotional: '0',
    status: 'open',
    error: '',
    createdAt: '2026-12-09T00:00:00Z',
    request: OKX_SPOT_ORDER,
    ...overrides,
  };
}
