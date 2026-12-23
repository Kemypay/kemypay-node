/**
 * Types of the KemyPay API objects covered by this SDK, written from the OpenAPI contract
 * (https://docs.kemypay.com/api-reference). Every amount is a decimal string in the unit of its currency
 * ("49.00" USD, "25.000000" USDT), never a number and never in the smallest unit.
 */

/** A decimal amount, as a string: `"49.00"`, `"25.5"`. Never a number. */
export type Amount = string;
/** ISO 8601 date-time, for example `"2026-12-22T10:05:00+00:00"`. */
export type Timestamp = string;
export type Mode = 'test' | 'live';
export type Metadata = Record<string, string>;
export type PaymentMethod = 'crypto' | 'mobile_money';
export type FeeBearer = 'merchant' | 'customer';

/** Page pagination (`page`, `limit`). */
export interface Pagination {
  page: number;
  limit: number;
  total: number;
  pages: number;
}

/** Cursor pagination: send `next_cursor` back as `cursor`; `null` means the last page. */
export interface CursorPagination {
  next_cursor: string | null;
}

export interface PageParams {
  /** Page number, from 1. */
  page?: number;
  /** 1 to 100, default 20. */
  limit?: number;
}

/** A page of results, with the pagination returned by the API. */
export interface ListResult<T, P = Pagination> {
  data: T[];
  pagination: P;
}

// ─────────────────────────── Payment sessions ───────────────────────────

export type PaymentSessionStatus = 'open' | 'completed' | 'expired' | 'cancelled';

export interface CreatePaymentSessionParams {
  /** In the unit of the currency, as a string: `"49.00"`. Comes from your database, never from the browser. */
  amount: Amount;
  /** ISO 4217 code: `"USD"`, `"EUR"`, or a local currency. */
  currency: string;
  /** Your order or invoice id: 1 to 100 letters, digits and `. _ : -`. Makes the call idempotent. */
  reference?: string;
  /** Leave it out to offer crypto AND mobile money (the default), or send `['crypto']` or `['mobile_money']`. */
  methods?: PaymentMethod[];
  /** Code of the mobile money service that receives the payment. Required for mobile money only if you have several services. */
  service?: string;
  /** Shown to the customer. 200 characters max. */
  description?: string;
  /** Where the hosted page sends the customer once paid. `https://` (in test mode, `http://localhost` too). */
  return_url?: string;
  /** Where the hosted page sends a customer who gives up. */
  cancel_url?: string;
  /** Receipt address. */
  customer_email?: string;
  /** Up to 10 keys (40 characters max) with text values (255 characters max). Never shown to the customer. */
  metadata?: Metadata;
}

export interface PaymentSessionPayment {
  method: PaymentMethod;
  /** Mobile money: the code of the payment (see `mobileMoneyCollections.retrieve`). */
  mobile_money_payment: string | null;
  /** Crypto: the final status of the crypto payment (`paid`, `paid_over`, `wrong_amount`, `paid_late`). */
  crypto_status: CryptoPaymentStatus | null;
}

export interface PaymentSession {
  id: string;
  object: 'payment_session';
  status: PaymentSessionStatus;
  amount: Amount;
  currency: string;
  description: string | null;
  methods: PaymentMethod[];
  service_code: string | null;
  reference: string | null;
  customer_email: string | null;
  metadata: Metadata;
  return_url: string | null;
  cancel_url: string | null;
  /** Send it to the browser (kemypay.js), never your secret key. `null` once the session is no longer `open`. */
  client_secret: string | null;
  /** Hosted payment page of this session. `null` once the session is no longer `open`. */
  url: string | null;
  /** How the session was paid; `null` until it is paid. */
  payment: PaymentSessionPayment | null;
  mode: Mode;
  created_at: Timestamp;
  expires_at: Timestamp;
  completed_at: Timestamp | null;
  cancelled_at: Timestamp | null;
  expired_at: Timestamp | null;
}

export interface ListPaymentSessionsParams extends PageParams {
  status?: PaymentSessionStatus;
}

// ─────────────────────────── Crypto ───────────────────────────

export type CryptoPaymentStatus =
  | 'created'
  | 'seen'
  | 'accepted'
  | 'wrong_amount_waiting'
  | 'paid'
  | 'paid_over'
  | 'wrong_amount'
  | 'paid_late'
  | 'expired'
  | 'cancelled'
  | 'under_review';

export interface CryptoAsset {
  /** `"USDT"`, `"USDC"`, `"BTC"`… */
  currency: string;
  /** `"TRON"`, `"BASE"`, `"SOLANA"`… */
  network: string;
  name: string;
  /** Maximum decimals of an amount in this pair. */
  decimals: number;
  /** `true` if you can create a payment on this pair right now. */
  available: boolean;
  /** Test key: the test network used. Live key: `null`. */
  testnet: string | null;
}

export interface CreateCryptoPaymentParams {
  /** The price of the order, in the crypto, as a string. Greater than 0, at most the `decimals` of the pair. */
  amount: Amount;
  currency: string;
  network: string;
  /** Your unique reference: 1 to 100 letters, digits and `. _ : -`. Makes the call idempotent. Used forever. */
  order_id: string;
  /** 5 to 1440, default 30. A number (integer), not a string. */
  expires_in_minutes?: number;
  /** From `"0"` to `"5"`, up to 2 decimals. A payment short by at most this percentage counts as `paid`. */
  underpaid_tolerance_percent?: string;
}

export interface CryptoPayment {
  id: string;
  order_id: string;
  /** Payments created from your dashboard only. */
  service_code: string | null;
  /** Payments of a dashboard payment link only. */
  link_id: string | null;
  status: CryptoPaymentStatus;
  /** `true` once the payment is closed. Late money can still change the status. */
  is_final: boolean;
  currency: string;
  network: string;
  /** Where your customer sends the money. */
  address: string;
  /** TON only: the reference your customer MUST put in the comment of the transfer. Absent on other networks. */
  memo?: string;
  /** The price you asked for. */
  amount: Amount;
  /** Network fee, paid by your customer. */
  network_fee: Amount;
  /** What your customer must send: `amount` + `network_fee`. */
  amount_to_pay: Amount;
  amount_received: Amount;
  /** KemyPay fee taken so far. */
  fee: Amount;
  /** Part of `network_fee` taken so far. */
  network_fee_charged: Amount;
  underpaid_tolerance_percent: string;
  expires_at: Timestamp;
  paid_at: Timestamp | null;
  created_at: Timestamp;
  /** Hosted payment page of this crypto payment. */
  checkout_url: string;
}

export interface CryptoTransfer {
  txid: string;
  amount: Amount;
  /** Sending address. */
  from: string;
  block: number;
  status: 'seen' | 'accepted' | 'confirmed' | 'orphaned';
  at: Timestamp;
  /** `false`: another currency than the one of the payment, not credited automatically. */
  counted: boolean;
}

export interface CryptoStatusChange {
  from: CryptoPaymentStatus | null;
  to: CryptoPaymentStatus;
  at: Timestamp;
}

/** Returned by `cryptoPayments.retrieve`: the payment, its on-chain transfers and its status history. */
export interface CryptoPaymentDetail extends CryptoPayment {
  transfers: CryptoTransfer[];
  history: CryptoStatusChange[];
}

export interface ListCryptoPaymentsParams {
  status?: CryptoPaymentStatus;
  /** The `next_cursor` of the previous page. */
  cursor?: string;
  /** 1 to 100, default 20. */
  limit?: number;
}

// ─────────────────────────── Mobile money ───────────────────────────

export type CollectionStatus = 'pending' | 'processing' | 'completed' | 'failed';

export type CollectionFailureCode =
  | 'payer_not_found'
  | 'payment_not_approved'
  | 'insufficient_balance'
  | 'payer_limit_reached'
  | 'invalid_phone_number'
  | 'invalid_amount'
  | 'operator_unavailable'
  | 'payment_in_progress'
  | 'expired'
  | 'unknown_error';

export interface CreateCollectionParams {
  /** The code of the service that collects. */
  service: string;
  /** The value of the goods, as a string. Respect the `decimals` of the operator. */
  amount: Amount;
  currency: string;
  /** Optional check (ISO 3166-1 alpha-3). Refused if the operator is in another country. */
  country?: string;
  /** Operator code. Optional: guessed from the phone number when missing. */
  operator?: string;
  /** Mobile money number with the country code. Spaces, dashes and `+` are removed. */
  phone_number: string;
  /** Your own unique reference (1 to 100 letters, digits, `. _ : -`). Makes the call safe to retry. */
  reference: string;
  /** Default: the setting of the service. */
  fee_bearer?: FeeBearer;
  /** Shown to your customer on the payment prompt. 4 to 22 letters, digits or spaces. */
  description?: string;
  /** Up to 10 keys with text values. Returned in the webhooks. */
  metadata?: Metadata;
  /** https. Takes priority over the `webhook_url` of the service for this payment. */
  webhook_url?: string;
  /** Takes priority over the `callback_url` of the service for this payment. */
  callback_url?: string;
}

export interface Collection {
  code: string;
  reference: string;
  service_code: string;
  status: CollectionStatus;
  country: string;
  operator: string;
  phone_number: string;
  currency: string;
  /** The value of the goods you sent. */
  value: Amount;
  /** What the customer pays. */
  amount: Amount;
  fee: Amount;
  fee_bearer: FeeBearer;
  /** Credited to the balance of the service when the payment succeeds. */
  net_amount: Amount;
  description: string | null;
  metadata: Metadata;
  failure_code: CollectionFailureCode | null;
  failure_message: string | null;
  /** The reference of the transaction at the operator, once paid. */
  operator_transaction_id: string | null;
  callback_url: string | null;
  /** The code of the payment link this payment comes from, or `null`. */
  payment_link: string | null;
  created_at: Timestamp;
  completed_at: Timestamp | null;
}

export interface ListCollectionsParams extends PageParams {
  /** Only the payments of this service (its code). */
  service?: string;
  status?: CollectionStatus;
}

export type PaymentLinkStatus = 'active' | 'paid' | 'expired' | 'disabled';

export interface CreatePaymentLinkParams {
  /** The code of the service that receives the payment. */
  service: string;
  /** Fixed: the customer cannot change it. */
  amount: Amount;
  /** ISO 4217 code of a currency collected by mobile money. */
  currency: string;
  /** Optional ISO 3166-1 alpha-3 code. Leave it out to let your customer choose among the countries of the currency. */
  country?: string;
  /** 3 to 200 characters: what your customer pays for. Shown on the page. */
  description: string;
  /** Your own reference (invoice, order), unique among your links. */
  reference?: string;
  /** Who pays the fee. Default: the setting of the service. */
  fee_bearer?: FeeBearer;
  /** Where to send the receipt when `notify_customer` is true. */
  customer_email?: string;
  /** Used in the email to the customer. */
  customer_name?: string;
  /** Email the customer when the payment succeeds or fails. Default `false`. */
  notify_customer?: boolean;
  /** Where to send your customer back after paying. Default: the `callback_url` of the service. */
  callback_url?: string;
  /** Up to 10 text values, copied to the payment. */
  metadata?: Metadata;
}

export interface PaymentLink {
  code: string;
  /** The page to share with your customer. */
  url: string;
  service_code: string;
  status: PaymentLinkStatus;
  amount: Amount;
  currency: string;
  country: string | null;
  description: string;
  reference: string | null;
  fee_bearer: FeeBearer;
  customer_email: string | null;
  customer_name: string | null;
  notify_customer: boolean;
  callback_url: string | null;
  metadata: Metadata;
  /** Payment attempts made on the page. */
  attempts: number;
  /** The successful payment, once the link is paid. */
  payment: Collection | null;
  created_at: Timestamp;
  /** 24 hours after creation. */
  expires_at: Timestamp;
  paid_at: Timestamp | null;
}

export interface ListPaymentLinksParams extends PageParams {
  /** Only the links of this service (its code). */
  service?: string;
  status?: PaymentLinkStatus;
}

// ─────────────────────────── Webhook events ───────────────────────────

export type PaymentSessionEventType =
  | 'payment_session.completed'
  | 'payment_session.expired'
  | 'payment_session.cancelled'
  | 'payment_session.payment_failed';

export type CollectionEventType = 'mobile_money.collection.completed' | 'mobile_money.collection.failed';

export type CryptoPaymentEventType =
  | 'crypto.payment.created'
  | 'crypto.payment.seen'
  | 'crypto.payment.accepted'
  | 'crypto.payment.reversed'
  | 'crypto.payment.wrong_amount_waiting'
  | 'crypto.payment.paid'
  | 'crypto.payment.paid_over'
  | 'crypto.payment.wrong_amount'
  | 'crypto.payment.expired'
  | 'crypto.payment.paid_late'
  | 'crypto.payment.cancelled'
  | 'crypto.payment.received'
  | 'crypto.payment.under_review';

/** `data` of a `crypto.payment.*` event: the payment (without `transfers` and `history`) plus three fields. */
export interface CryptoPaymentEventData extends CryptoPayment {
  object: 'crypto_payment';
  /** Grows with every event (it can jump). Ignore an event with a lower number than the one you processed. */
  object_version: number;
  /** Only on events caused by an incoming transfer. */
  transfer?: {
    txid: string;
    amount: Amount;
    network_fee: Amount;
    fee: Amount;
    /** Credited to your balance. */
    net: Amount;
  };
}

interface EventBase<TType extends string, TData> {
  /** Stable event id: the same on every retry. Store it and process each event once. */
  id: string;
  type: TType;
  created_at: Timestamp;
  data: TData;
  /** `live` or `test`. Never deliver a real order on a `test` event. */
  mode: Mode;
}

export type PaymentSessionEvent = EventBase<PaymentSessionEventType, PaymentSession>;
export type CollectionEvent = EventBase<CollectionEventType, Collection>;
export type CryptoPaymentEvent = EventBase<CryptoPaymentEventType, CryptoPaymentEventData>;
/** Any other event (payouts, withdrawals, events added later): `data` is not typed by this SDK. */
export type UnknownEvent = EventBase<string, Record<string, unknown>>;

/**
 * A verified webhook event of the payment flows covered by this SDK. Narrow it with `event.type`:
 *
 * ```ts
 * if (event.type === 'payment_session.completed') event.data.reference; // typed as PaymentSession
 * ```
 *
 * Other event types may reach the same endpoint (an event added later, a payout…): keep a `default:` branch that
 * answers `200` and ignores them. Cast to `UnknownEvent` to read them.
 */
export type KemyPayEvent = PaymentSessionEvent | CollectionEvent | CryptoPaymentEvent;
