import { AuthenticationError, KemyPayError } from './errors.js';
import type { FetchLike, HttpConfig } from './http.js';
import { DEFAULT_BASE_URL, DEFAULT_MAX_RETRIES, DEFAULT_TIMEOUT_MS } from './http.js';
import { CryptoAssets, CryptoPayments } from './resources/crypto.js';
import { MobileMoneyCollections, MobileMoneyPaymentLinks } from './resources/mobile-money.js';
import { PaymentSessions } from './resources/payment-sessions.js';
import { VERSION } from './version.js';
import { webhooks } from './webhooks.js';

export interface KemyPayConfig {
  /** API base URL. Default `https://api.kemypay.com/v1`. */
  baseUrl?: string;
  /** Milliseconds before giving up on one attempt. Default 30 000. */
  timeout?: number;
  /**
   * Retries after a network error, a timeout, a 5xx or a 429, with growing waits. Default 2.
   * GET calls are retried; POST calls only when they cannot charge twice (a `reference` / `order_id` is sent) or on 429.
   */
  maxRetries?: number;
  /** Your own `fetch` (proxy, tests, logging). Default: the global `fetch` of Node.js 18+. */
  fetch?: FetchLike;
}

const SECRET_KEY_PATTERN = /^sk_(live|test)_[A-Za-z0-9_-]+$/;

let browserWarningShown = false;

function looksLikeBrowser(): boolean {
  const g = globalThis as { window?: unknown; document?: unknown };
  return typeof g.window !== 'undefined' && typeof g.document !== 'undefined';
}

/**
 * The KemyPay server client. Create one per secret key and reuse it.
 *
 * ```ts
 * import KemyPay from '@kemypay/node';
 * const kemypay = new KemyPay(process.env.KEMYPAY_SECRET_KEY!);
 * const session = await kemypay.paymentSessions.create({ amount: '49.00', currency: 'USD', reference: 'order-1042' });
 * ```
 */
export class KemyPay {
  static readonly VERSION = VERSION;
  /** Also available without a client: `KemyPay.webhooks.constructEvent(...)`. */
  static readonly webhooks = webhooks;

  readonly paymentSessions: PaymentSessions;
  readonly cryptoAssets: CryptoAssets;
  readonly cryptoPayments: CryptoPayments;
  readonly mobileMoneyCollections: MobileMoneyCollections;
  readonly mobileMoneyPaymentLinks: MobileMoneyPaymentLinks;
  readonly webhooks = webhooks;
  /** `test` for a `sk_test_` key, `live` for a `sk_live_` key. */
  readonly mode: 'test' | 'live';

  constructor(apiKey: string, config: KemyPayConfig = {}) {
    if (typeof apiKey !== 'string' || apiKey.trim() === '') {
      throw new AuthenticationError({
        code: 'INVALID_API_KEY',
        message: 'No API key given. Pass your secret key (sk_test_… or sk_live_…), for example from process.env.KEMYPAY_SECRET_KEY.',
      });
    }
    const key = apiKey.trim();
    if (key.startsWith('pk_')) {
      throw new AuthenticationError({
        code: 'PUBLISHABLE_KEY_NOT_ALLOWED',
        message:
          'This is a publishable key (pk_…). @kemypay/node runs on your server and needs your SECRET key (sk_…). Publishable keys belong in the browser, with kemypay.js.',
      });
    }
    if (!SECRET_KEY_PATTERN.test(key)) {
      throw new AuthenticationError({
        code: 'INVALID_API_KEY',
        message: 'This does not look like a KemyPay secret key: it must start with sk_test_ or sk_live_.',
      });
    }
    if (looksLikeBrowser() && !browserWarningShown) {
      browserWarningShown = true;
      console.warn(
        '[@kemypay/node] You are using your SECRET key in a browser. Anyone can read it there: revoke it now in Developers → API keys, call KemyPay from your server, and use kemypay.js with a publishable key (pk_…) in the page.',
      );
    }

    const fetchImpl = config.fetch ?? (globalThis.fetch ? globalThis.fetch.bind(globalThis) : undefined);
    if (!fetchImpl) {
      throw new KemyPayError({
        code: 'INVALID_ARGUMENT',
        message: 'No fetch available. Use Node.js 18 or later, or pass `fetch` in the options.',
      });
    }
    const timeout = config.timeout ?? DEFAULT_TIMEOUT_MS;
    const maxRetries = config.maxRetries ?? DEFAULT_MAX_RETRIES;
    if (!Number.isFinite(timeout) || timeout <= 0) {
      throw new KemyPayError({ code: 'INVALID_ARGUMENT', message: '`timeout` must be a positive number of milliseconds.' });
    }
    if (!Number.isInteger(maxRetries) || maxRetries < 0) {
      throw new KemyPayError({ code: 'INVALID_ARGUMENT', message: '`maxRetries` must be an integer, 0 or more.' });
    }

    const http: HttpConfig = {
      apiKey: key,
      baseUrl: (config.baseUrl ?? DEFAULT_BASE_URL).replace(/\/+$/, ''),
      timeout,
      maxRetries,
      fetch: fetchImpl as FetchLike,
    };
    // The key stays out of enumerable properties: console.log(kemypay) or JSON.stringify(kemypay) never show it.
    Object.defineProperty(this, '_http', { value: http, enumerable: false });

    this.mode = key.startsWith('sk_live_') ? 'live' : 'test';
    this.paymentSessions = new PaymentSessions(http);
    this.cryptoAssets = new CryptoAssets(http);
    this.cryptoPayments = new CryptoPayments(http);
    this.mobileMoneyCollections = new MobileMoneyCollections(http);
    this.mobileMoneyPaymentLinks = new MobileMoneyPaymentLinks(http);
  }
}
