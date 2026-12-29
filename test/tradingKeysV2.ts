import type {
  TradingKey,
  TradingKeyDescription,
  TradingOrder,
  TradingOrderPreview,
  TradingTypedOrder,
} from '../src/resources/tradingKeys.js';
import { page } from './marketV2.js';

// Fixtures of the trading-key routes (alva-ai/alxd#19); TRADING_FIXTURES is
// checked against the contract by test/fixturesV2.test.ts.

export const KEY = 'trading_key_0a1';
export const OTHER_KEY = 'trading_key_0b2';
export const TRADING_ACCOUNT = 'trading_account_0a1';
export const OTHER_ACCOUNT = 'trading_account_0b2';
export const TRADING_ORDER = 'trading_order_0a1';
export const AUTOMATION = 'automation_0a1';

export const OKX_SPOT_ORDER: TradingTypedOrder = {
  okxSpot: {
    pair: 'OKX_SPOT_BTC_USDT',
    side: 'SIDE_BUY',
    type: 'ORDER_TYPE_LIMIT',
    baseQty: '0.001',
    price: '60000',
  },
};

export function tradingKey(overrides: Partial<TradingKey> = {}): TradingKey {
  return {
    id: KEY,
    version: 1,
    holder: {
      type: 'ALVA_AGENT',
      ref: 'cronjob.42',
      automationId: AUTOMATION,
    },
    accounts: [TRADING_ACCOUNT],
    kinds: ['CRYPTO_SPOT'],
    symbols: [],
    direction: 'BUY_SELL',
    fundedUsd: '500',
    cash: '500',
    reservedUsd: '0',
    sellQuantities: [],
    holdings: [],
    maxLeverage: 1,
    expiresAt: '2026-12-31T00:00:00Z',
    revokedAt: null,
    positions: [
      {
        accountId: TRADING_ACCOUNT,
        pair: 'OKX_SPOT_BTC_USDT',
        quantity: '0.001',
        averagePrice: '60000',
        leverage: 1,
        marginUsd: null,
        stop: null,
      },
    ],
    ...overrides,
  };
}

export function description(): TradingKeyDescription {
  return {
    id: KEY,
    key: tradingKey(),
    availableUsd: '500',
    accounts: [
      {
        accountId: TRADING_ACCOUNT,
        venue: 'okx',
        environment: 'PAPER',
        externalAccount: 'main',
        tradable: true,
        reason: null,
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
                oneOf: null,
                role: 'order',
                help: 'canonical pair to trade',
              },
              {
                name: 'type',
                type: 'enum',
                values: ['ORDER_TYPE_MARKET', 'ORDER_TYPE_LIMIT'],
                required: true,
                oneOf: null,
                role: 'order',
                help: 'order type',
              },
            ],
          },
        ],
      },
    ],
    rules: ['orders that open exposure are limit orders with a price'],
  };
}

export function preview(): TradingOrderPreview {
  return {
    effect: 'OPEN',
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
    pair: 'OKX_SPOT_BTC_USDT',
    side: 'BUY',
    effect: 'OPEN',
    quantity: '0.001',
    filledQuantity: '0',
    filledNotional: '0',
    status: 'OPEN',
    error: null,
    label: null,
    releaseSeq: null,
    leverage: 1,
    createdAt: '2026-12-09T00:00:00Z',
    request: OKX_SPOT_ORDER,
    ...overrides,
  };
}

export const TRADING_FIXTURES = [
  ['TradingKeyList', page([tradingKey()])],
  ['TradingKeyDescription', description()],
  ['TradingOrderPreview', preview()],
  ['TradingOrderList', page([tradingOrder()])],
  ['TradingOrder', tradingOrder({ status: 'REJECTED', error: 'rejected' })],
] as const;
