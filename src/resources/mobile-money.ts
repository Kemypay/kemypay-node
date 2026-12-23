import type { RequestOptions } from '../http.js';
import type {
  Collection,
  CreateCollectionParams,
  CreatePaymentLinkParams,
  ListCollectionsParams,
  ListPaymentLinksParams,
  ListResult,
  Pagination,
  PaymentLink,
} from '../types.js';
import { Resource, requireAmount, requireObject, requireString, segment } from './base.js';

/** Mobile money collections: the customer gets a prompt on their phone and approves with their PIN. */
export class MobileMoneyCollections extends Resource {
  /**
   * `POST /mobile-money/collections`. `reference` is required and makes the call safe to retry: the same request
   * returns the same payment, the customer is never charged twice. The result arrives by webhook.
   */
  async create(params: CreateCollectionParams, options?: RequestOptions): Promise<Collection> {
    const body = requireObject(params, 'params');
    requireString(body, 'service');
    requireAmount(body);
    requireString(body, 'currency');
    requireString(body, 'phone_number');
    requireString(body, 'reference');
    return this.call({ method: 'POST', path: '/mobile-money/collections', body, idempotent: true, options });
  }

  /** `GET /mobile-money/collections/{code}`. Prefer webhooks to polling. */
  async retrieve(code: string, options?: RequestOptions): Promise<Collection> {
    return this.call({ method: 'GET', path: `/mobile-money/collections/${segment(code, 'code')}`, options });
  }

  /** `GET /mobile-money/collections`: newest first, in the mode of your key. */
  async list(params: ListCollectionsParams = {}, options?: RequestOptions): Promise<ListResult<Collection, Pagination>> {
    const { service, status, page, limit } = requireObject(params, 'params') as ListCollectionsParams;
    return this.fetchList('/mobile-money/collections', { service, status, page, limit }, options);
  }
}

/** Mobile money payment links: a hosted page for a fixed amount, paid once, valid 24 hours. */
export class MobileMoneyPaymentLinks extends Resource {
  /** `POST /mobile-money/payment-links`. Not retried automatically after a network error (no documented idempotency). */
  async create(params: CreatePaymentLinkParams, options?: RequestOptions): Promise<PaymentLink> {
    const body = requireObject(params, 'params');
    requireString(body, 'service');
    requireAmount(body);
    requireString(body, 'currency');
    requireString(body, 'description');
    return this.call({ method: 'POST', path: '/mobile-money/payment-links', body, options });
  }

  /** `GET /mobile-money/payment-links/{code}`: the link, its status and, once paid, the payment. */
  async retrieve(code: string, options?: RequestOptions): Promise<PaymentLink> {
    return this.call({ method: 'GET', path: `/mobile-money/payment-links/${segment(code, 'code')}`, options });
  }

  /** `POST /mobile-money/payment-links/{code}/disable`: closes an `active` link at once. */
  async disable(code: string, options?: RequestOptions): Promise<PaymentLink> {
    return this.call({ method: 'POST', path: `/mobile-money/payment-links/${segment(code, 'code')}/disable`, options });
  }

  /** `GET /mobile-money/payment-links`: newest first, in the mode of your key. */
  async list(params: ListPaymentLinksParams = {}, options?: RequestOptions): Promise<ListResult<PaymentLink, Pagination>> {
    const { service, status, page, limit } = requireObject(params, 'params') as ListPaymentLinksParams;
    return this.fetchList('/mobile-money/payment-links', { service, status, page, limit }, options);
  }
}
