import type { RequestOptions } from '../http.js';
import type {
  CreateCryptoPaymentParams,
  CryptoAsset,
  CryptoPayment,
  CryptoPaymentDetail,
  CursorPagination,
  ListCryptoPaymentsParams,
  ListResult,
} from '../types.js';
import { Resource, invalid, requireAmount, requireObject, requireString, segment } from './base.js';

/** `GET /crypto/assets`: the currency + network pairs your key can use right now. */
export class CryptoAssets extends Resource {
  async list(options?: RequestOptions): Promise<CryptoAsset[]> {
    return this.call({ method: 'GET', path: '/crypto/assets', options });
  }
}

/** Crypto payments: a deposit address, the exact amount to send and a hosted page, on the network you choose. */
export class CryptoPayments extends Resource {
  /**
   * `POST /crypto/payments`. `order_id` makes the call idempotent: the same `order_id` and content return the existing
   * payment (so the SDK may safely retry it); another content throws a `409`.
   */
  async create(params: CreateCryptoPaymentParams, options?: RequestOptions): Promise<CryptoPayment> {
    const body = requireObject(params, 'params');
    requireAmount(body);
    requireString(body, 'currency');
    requireString(body, 'network');
    requireString(body, 'order_id');
    const minutes = body['expires_in_minutes'];
    if (minutes !== undefined && (typeof minutes !== 'number' || !Number.isInteger(minutes))) {
      throw invalid('`expires_in_minutes` must be an integer number (5 to 1440), not a string.', 'expires_in_minutes');
    }
    requireAmount(body, 'underpaid_tolerance_percent', false);
    return this.call({ method: 'POST', path: '/crypto/payments', body, idempotent: true, options });
  }

  /** `GET /crypto/payments/{id}`: the payment, its on-chain `transfers` and its status `history`. */
  async retrieve(id: string, options?: RequestOptions): Promise<CryptoPaymentDetail> {
    return this.call({ method: 'GET', path: `/crypto/payments/${segment(id, 'id')}`, options });
  }

  /** `POST /crypto/payments/{id}/cancel`: only while nothing was received. Already cancelled: returned again. */
  async cancel(id: string, options?: RequestOptions): Promise<CryptoPayment> {
    return this.call({ method: 'POST', path: `/crypto/payments/${segment(id, 'id')}/cancel`, options });
  }

  /** `GET /crypto/payments`: one page, newest first. Send `pagination.next_cursor` back as `cursor`. */
  async list(params: ListCryptoPaymentsParams = {}, options?: RequestOptions): Promise<ListResult<CryptoPayment, CursorPagination>> {
    const { status, cursor, limit } = requireObject(params, 'params') as ListCryptoPaymentsParams;
    return this.fetchList('/crypto/payments', { status, cursor, limit }, options);
  }

  /** Every payment, page after page: `for await (const payment of kemypay.cryptoPayments.listAll()) { … }`. */
  async *listAll(params: Omit<ListCryptoPaymentsParams, 'cursor'> = {}, options?: RequestOptions): AsyncGenerator<CryptoPayment> {
    let cursor: string | undefined;
    for (;;) {
      const page = await this.list({ ...params, cursor }, options);
      yield* page.data;
      const next = page.pagination?.next_cursor;
      if (!next || page.data.length === 0) return;
      cursor = next;
    }
  }
}
