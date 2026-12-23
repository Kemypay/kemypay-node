import type { RequestOptions } from '../http.js';
import type {
  CreatePaymentSessionParams,
  ListPaymentSessionsParams,
  ListResult,
  Pagination,
  PaymentSession,
} from '../types.js';
import { Resource, invalid, requireAmount, requireObject, requireString, segment } from './base.js';

const METHODS = ['crypto', 'mobile_money'];

/**
 * Payment sessions: your server fixes the amount and gets a `client_secret` for the browser (kemypay.js) and a hosted
 * payment page (`url`). Crypto AND mobile money by default.
 */
export class PaymentSessions extends Resource {
  /**
   * `POST /payment-sessions`. With a `reference`, the call is idempotent: the same reference and body return the same
   * session (and the SDK may safely retry it); another body with the same reference throws `IDEMPOTENCY_CONFLICT`.
   */
  async create(params: CreatePaymentSessionParams, options?: RequestOptions): Promise<PaymentSession> {
    const body = requireObject(params, 'params');
    requireAmount(body);
    requireString(body, 'currency');
    if (body['methods'] !== undefined) {
      const methods = body['methods'];
      if (!Array.isArray(methods) || methods.length === 0 || !methods.every((m) => METHODS.includes(m as string))) {
        throw invalid('`methods` must be ["crypto"], ["mobile_money"] or ["crypto", "mobile_money"], or be left out (both).', 'methods');
      }
    }
    return this.call({
      method: 'POST',
      path: '/payment-sessions',
      body,
      idempotent: typeof body['reference'] === 'string' && body['reference'] !== '',
      options,
    });
  }

  /** `GET /payment-sessions/{id}`: the session with its status up to date. The safety net next to the webhook. */
  async retrieve(id: string, options?: RequestOptions): Promise<PaymentSession> {
    return this.call({ method: 'GET', path: `/payment-sessions/${segment(id, 'id')}`, options });
  }

  /** `POST /payment-sessions/{id}/cancel`. Only an `open` session; otherwise `409 PAYMENT_SESSION_CLOSED`. */
  async cancel(id: string, options?: RequestOptions): Promise<PaymentSession> {
    return this.call({ method: 'POST', path: `/payment-sessions/${segment(id, 'id')}/cancel`, options });
  }

  /** `GET /payment-sessions`: your sessions, newest first, in the mode of your key. */
  async list(params: ListPaymentSessionsParams = {}, options?: RequestOptions): Promise<ListResult<PaymentSession, Pagination>> {
    const { status, page, limit } = requireObject(params, 'params') as ListPaymentSessionsParams;
    return this.fetchList('/payment-sessions', { status, page, limit }, options);
  }
}
