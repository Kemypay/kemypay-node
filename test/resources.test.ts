import { afterEach, describe, expect, it } from 'vitest';
import { InvalidRequestError, type KemyPayError } from '../src';
import { COLLECTION, CRYPTO_PAYMENT, PAYMENT_LINK, SESSION, client, fakeApi, ok } from './helpers';

let api: Awaited<ReturnType<typeof fakeApi>> | null = null;
afterEach(async () => {
  await api?.close();
  api = null;
});

async function catchError(promise: Promise<unknown>): Promise<KemyPayError> {
  try {
    await promise;
  } catch (error) {
    return error as KemyPayError;
  }
  throw new Error('expected an error');
}

describe('paymentSessions', () => {
  it('create: POST /payment-sessions with the body as given', async () => {
    api = await fakeApi(() => ({ ...ok(SESSION), status: 201 }));
    const { kemypay } = client(api.baseUrl);
    const params = {
      amount: '49.00',
      currency: 'USD',
      reference: 'order-1042',
      description: 'Acme Pro, 1 year',
      methods: ['crypto', 'mobile_money'] as ('crypto' | 'mobile_money')[],
      return_url: 'https://shop.example.com/thanks',
      cancel_url: 'https://shop.example.com/cart',
      customer_email: 'customer@example.com',
      metadata: { order_id: '1042' },
    };
    const session = await kemypay.paymentSessions.create(params);
    expect(api.calls[0]!.method).toBe('POST');
    expect(api.calls[0]!.path).toBe('/v1/payment-sessions');
    expect(api.calls[0]!.body).toEqual(params);
    expect(session.client_secret).toBe(SESSION.client_secret);
    expect(session.amount).toBe('49.00');
  });

  it('create: refuses a number amount before calling the API', async () => {
    api = await fakeApi(() => ok(SESSION));
    const { kemypay } = client(api.baseUrl);
    const error = await catchError(kemypay.paymentSessions.create({ amount: 49 as unknown as string, currency: 'USD' }));
    expect(error).toBeInstanceOf(InvalidRequestError);
    expect(error.code).toBe('INVALID_ARGUMENT');
    expect(error.message).toMatch(/string such as "49.00"/);
    expect(error.details).toHaveProperty('amount');
    expect(api.calls).toHaveLength(0);
  });

  it('create: refuses a negative or malformed amount, a missing currency, bad methods', async () => {
    api = await fakeApi(() => ok(SESSION));
    const { kemypay } = client(api.baseUrl);
    expect((await catchError(kemypay.paymentSessions.create({ amount: '-1', currency: 'USD' }))).code).toBe('INVALID_ARGUMENT');
    expect((await catchError(kemypay.paymentSessions.create({ amount: '1,50', currency: 'USD' }))).code).toBe('INVALID_ARGUMENT');
    expect((await catchError(kemypay.paymentSessions.create({ amount: '1.50' } as never))).details).toHaveProperty('currency');
    expect((await catchError(kemypay.paymentSessions.create({ amount: '1', currency: 'USD', methods: [] }))).details).toHaveProperty('methods');
    expect(
      (await catchError(kemypay.paymentSessions.create({ amount: '1', currency: 'USD', methods: ['card' as 'crypto'] }))).details,
    ).toHaveProperty('methods');
    expect((await catchError(kemypay.paymentSessions.create(null as never))).code).toBe('INVALID_ARGUMENT');
    expect(api.calls).toHaveLength(0);
  });

  it('retrieve: GET /payment-sessions/{id}, id URL-encoded', async () => {
    api = await fakeApi(() => ok(SESSION));
    const { kemypay } = client(api.baseUrl);
    await kemypay.paymentSessions.retrieve(SESSION.id);
    await kemypay.paymentSessions.retrieve('a/b?c');
    expect(api.calls[0]!.method).toBe('GET');
    expect(api.calls[0]!.path).toBe(`/v1/payment-sessions/${SESSION.id}`);
    expect(api.calls[1]!.url).toBe('/v1/payment-sessions/a%2Fb%3Fc');
  });

  it('retrieve: refuses an empty id', async () => {
    api = await fakeApi(() => ok(SESSION));
    const { kemypay } = client(api.baseUrl);
    expect((await catchError(kemypay.paymentSessions.retrieve(''))).code).toBe('INVALID_ARGUMENT');
    expect((await catchError(kemypay.paymentSessions.cancel(undefined as never))).code).toBe('INVALID_ARGUMENT');
    expect(api.calls).toHaveLength(0);
  });

  it('cancel: POST /payment-sessions/{id}/cancel without body', async () => {
    api = await fakeApi(() => ok({ ...SESSION, status: 'cancelled' }));
    const { kemypay } = client(api.baseUrl);
    const session = await kemypay.paymentSessions.cancel(SESSION.id);
    expect(api.calls[0]!.method).toBe('POST');
    expect(api.calls[0]!.path).toBe(`/v1/payment-sessions/${SESSION.id}/cancel`);
    expect(api.calls[0]!.body).toBeUndefined();
    expect(session.status).toBe('cancelled');
  });

  it('cancel: a closed session gives PAYMENT_SESSION_CLOSED with its status', async () => {
    api = await fakeApi(() => ({
      status: 409,
      body: { success: false, error: { code: 'PAYMENT_SESSION_CLOSED', message: 'Closed.', details: { status: 'completed' } } },
    }));
    const { kemypay } = client(api.baseUrl);
    const error = await catchError(kemypay.paymentSessions.cancel(SESSION.id));
    expect(error.code).toBe('PAYMENT_SESSION_CLOSED');
    expect(error.details).toEqual({ status: 'completed' });
    expect(api.calls).toHaveLength(1);
  });

  it('list: query parameters and pagination', async () => {
    api = await fakeApi(() => ok([SESSION], { pagination: { page: 2, limit: 10, total: 11, pages: 2 } }));
    const { kemypay } = client(api.baseUrl);
    const page = await kemypay.paymentSessions.list({ status: 'open', page: 2, limit: 10 });
    expect(api.calls[0]!.path).toBe('/v1/payment-sessions');
    expect(Object.fromEntries(api.calls[0]!.query)).toEqual({ status: 'open', page: '2', limit: '10' });
    expect(page.data).toHaveLength(1);
    expect(page.pagination.total).toBe(11);
    await kemypay.paymentSessions.list();
    expect(api.calls[1]!.url).toBe('/v1/payment-sessions');
  });
});

describe('cryptoAssets', () => {
  it('list: GET /crypto/assets', async () => {
    const assets = [{ currency: 'USDT', network: 'TRON', name: 'Tether USD (TRC-20)', decimals: 6, available: true, testnet: 'TRON_NILE' }];
    api = await fakeApi(() => ok(assets));
    const { kemypay } = client(api.baseUrl);
    expect(await kemypay.cryptoAssets.list()).toEqual(assets);
    expect(api.calls[0]!.method).toBe('GET');
    expect(api.calls[0]!.path).toBe('/v1/crypto/assets');
  });
});

describe('cryptoPayments', () => {
  it('create: POST /crypto/payments, retried safely thanks to order_id', async () => {
    api = await fakeApi((_r, i) => (i === 0 ? { status: 503, raw: '' } : { ...ok(CRYPTO_PAYMENT), status: 201 }));
    const { kemypay } = client(api.baseUrl);
    const params = {
      amount: '25.00',
      currency: 'USDT',
      network: 'TRON',
      order_id: 'order-2026-12-20-0001',
      expires_in_minutes: 30,
      underpaid_tolerance_percent: '0.5',
    };
    const payment = await kemypay.cryptoPayments.create(params);
    expect(api.calls).toHaveLength(2);
    expect(api.calls[1]!.path).toBe('/v1/crypto/payments');
    expect(api.calls[1]!.body).toEqual(params);
    expect(payment.amount_to_pay).toBe('26.000000');
  });

  it('create: validates required fields and types', async () => {
    api = await fakeApi(() => ok(CRYPTO_PAYMENT));
    const { kemypay } = client(api.baseUrl);
    const base = { amount: '25.00', currency: 'USDT', network: 'TRON', order_id: 'o-1' };
    expect((await catchError(kemypay.cryptoPayments.create({ ...base, order_id: '' }))).details).toHaveProperty('order_id');
    expect((await catchError(kemypay.cryptoPayments.create({ ...base, network: undefined as never }))).details).toHaveProperty('network');
    expect(
      (await catchError(kemypay.cryptoPayments.create({ ...base, expires_in_minutes: '30' as unknown as number }))).details,
    ).toHaveProperty('expires_in_minutes');
    expect(
      (await catchError(kemypay.cryptoPayments.create({ ...base, underpaid_tolerance_percent: 0.5 as unknown as string }))).details,
    ).toHaveProperty('underpaid_tolerance_percent');
    expect((await catchError(kemypay.cryptoPayments.create({ ...base, amount: 25 as unknown as string }))).details).toHaveProperty('amount');
    expect(api.calls).toHaveLength(0);
  });

  it('retrieve: GET /crypto/payments/{id} with transfers and history', async () => {
    const detail = { ...CRYPTO_PAYMENT, transfers: [], history: [{ from: null, to: 'created', at: '2026-12-20T10:00:00+00:00' }] };
    api = await fakeApi(() => ok(detail));
    const { kemypay } = client(api.baseUrl);
    const payment = await kemypay.cryptoPayments.retrieve(CRYPTO_PAYMENT.id);
    expect(api.calls[0]!.path).toBe(`/v1/crypto/payments/${CRYPTO_PAYMENT.id}`);
    expect(payment.history[0]!.to).toBe('created');
  });

  it('cancel: POST /crypto/payments/{id}/cancel', async () => {
    api = await fakeApi(() => ok({ ...CRYPTO_PAYMENT, status: 'cancelled', is_final: true }));
    const { kemypay } = client(api.baseUrl);
    const payment = await kemypay.cryptoPayments.cancel(CRYPTO_PAYMENT.id);
    expect(api.calls[0]!.method).toBe('POST');
    expect(api.calls[0]!.path).toBe(`/v1/crypto/payments/${CRYPTO_PAYMENT.id}/cancel`);
    expect(payment.status).toBe('cancelled');
  });

  it('list: cursor pagination', async () => {
    api = await fakeApi(() => ok([CRYPTO_PAYMENT], { pagination: { next_cursor: '019b0000-0000-7000-8000-000000000001' } }));
    const { kemypay } = client(api.baseUrl);
    const page = await kemypay.cryptoPayments.list({ status: 'paid', limit: 1, cursor: '019b0000-0000-7000-8000-000000000000' });
    expect(Object.fromEntries(api.calls[0]!.query)).toEqual({
      status: 'paid',
      limit: '1',
      cursor: '019b0000-0000-7000-8000-000000000000',
    });
    expect(page.pagination.next_cursor).toBe('019b0000-0000-7000-8000-000000000001');
  });

  it('listAll: follows next_cursor until null', async () => {
    api = await fakeApi((req) => {
      const cursor = req.query.get('cursor');
      if (!cursor) return ok([{ ...CRYPTO_PAYMENT, id: 'p1' }, { ...CRYPTO_PAYMENT, id: 'p2' }], { pagination: { next_cursor: 'c2' } });
      if (cursor === 'c2') return ok([{ ...CRYPTO_PAYMENT, id: 'p3' }], { pagination: { next_cursor: null } });
      return ok([], { pagination: { next_cursor: null } });
    });
    const { kemypay } = client(api.baseUrl);
    const ids: string[] = [];
    for await (const payment of kemypay.cryptoPayments.listAll({ status: 'paid' })) ids.push(payment.id);
    expect(ids).toEqual(['p1', 'p2', 'p3']);
    expect(api.calls).toHaveLength(2);
    expect(api.calls[1]!.query.get('status')).toBe('paid');
  });
});

describe('mobileMoneyCollections', () => {
  it('create: POST /mobile-money/collections, retried safely thanks to reference', async () => {
    api = await fakeApi((_r, i) => (i === 0 ? { status: 500, raw: '' } : { ...ok(COLLECTION), status: 201 }));
    const { kemypay } = client(api.baseUrl);
    const params = {
      service: COLLECTION.service_code,
      amount: '1500',
      currency: 'KES',
      phone_number: '254712345789',
      reference: 'order-1043',
      description: 'Acme Pro',
      metadata: { user_id: '42' },
    };
    const collection = await kemypay.mobileMoneyCollections.create(params);
    expect(api.calls).toHaveLength(2);
    expect(api.calls[1]!.path).toBe('/v1/mobile-money/collections');
    expect(api.calls[1]!.body).toEqual(params);
    expect(collection.status).toBe('processing');
  });

  it('create: reference, service and phone number are required', async () => {
    api = await fakeApi(() => ok(COLLECTION));
    const { kemypay } = client(api.baseUrl);
    const base = { service: 's', amount: '1500', currency: 'KES', phone_number: '254712345789', reference: 'r' };
    expect((await catchError(kemypay.mobileMoneyCollections.create({ ...base, reference: undefined as never }))).details).toHaveProperty('reference');
    expect((await catchError(kemypay.mobileMoneyCollections.create({ ...base, service: '' }))).details).toHaveProperty('service');
    expect((await catchError(kemypay.mobileMoneyCollections.create({ ...base, phone_number: '' }))).details).toHaveProperty('phone_number');
    expect(api.calls).toHaveLength(0);
  });

  it('retrieve: GET /mobile-money/collections/{code}', async () => {
    api = await fakeApi(() => ok({ ...COLLECTION, status: 'completed' }));
    const { kemypay } = client(api.baseUrl);
    const collection = await kemypay.mobileMoneyCollections.retrieve(COLLECTION.code);
    expect(api.calls[0]!.path).toBe(`/v1/mobile-money/collections/${COLLECTION.code}`);
    expect(collection.status).toBe('completed');
  });

  it('list: filters and page pagination', async () => {
    api = await fakeApi(() => ok([COLLECTION], { pagination: { page: 1, limit: 20, total: 1, pages: 1 } }));
    const { kemypay } = client(api.baseUrl);
    const page = await kemypay.mobileMoneyCollections.list({ service: 's1', status: 'completed', limit: 20 });
    expect(Object.fromEntries(api.calls[0]!.query)).toEqual({ service: 's1', status: 'completed', limit: '20' });
    expect(page.pagination.pages).toBe(1);
  });
});

describe('mobileMoneyPaymentLinks', () => {
  it('create: POST /mobile-money/payment-links, not retried after a 5xx', async () => {
    api = await fakeApi(() => ({ status: 503, raw: '' }));
    const { kemypay } = client(api.baseUrl);
    const error = await catchError(
      kemypay.mobileMoneyPaymentLinks.create({ service: 's', amount: '1500', currency: 'KES', description: 'Invoice 1042', reference: 'INV-1042' }),
    );
    expect(error.status).toBe(503);
    expect(api.calls).toHaveLength(1);
    expect(api.calls[0]!.path).toBe('/v1/mobile-money/payment-links');
  });

  it('create: returns the link', async () => {
    api = await fakeApi(() => ({ ...ok(PAYMENT_LINK), status: 201 }));
    const { kemypay } = client(api.baseUrl);
    const params = { service: 's', amount: '1500', currency: 'KES', description: 'Invoice 1042', notify_customer: true, customer_email: 'c@example.com' };
    const link = await kemypay.mobileMoneyPaymentLinks.create(params);
    expect(api.calls[0]!.body).toEqual(params);
    expect(link.url).toBe(PAYMENT_LINK.url);
  });

  it('create: description is required', async () => {
    api = await fakeApi(() => ok(PAYMENT_LINK));
    const { kemypay } = client(api.baseUrl);
    const error = await catchError(kemypay.mobileMoneyPaymentLinks.create({ service: 's', amount: '1500', currency: 'KES' } as never));
    expect(error.details).toHaveProperty('description');
  });

  it('retrieve and disable', async () => {
    api = await fakeApi((req) => ok({ ...PAYMENT_LINK, status: req.method === 'POST' ? 'disabled' : 'active' }));
    const { kemypay } = client(api.baseUrl);
    expect((await kemypay.mobileMoneyPaymentLinks.retrieve(PAYMENT_LINK.code)).status).toBe('active');
    expect((await kemypay.mobileMoneyPaymentLinks.disable(PAYMENT_LINK.code)).status).toBe('disabled');
    expect(api.calls[0]!.path).toBe(`/v1/mobile-money/payment-links/${PAYMENT_LINK.code}`);
    expect(api.calls[1]!.method).toBe('POST');
    expect(api.calls[1]!.path).toBe(`/v1/mobile-money/payment-links/${PAYMENT_LINK.code}/disable`);
  });

  it('list: filters', async () => {
    api = await fakeApi(() => ok([PAYMENT_LINK], { pagination: { page: 1, limit: 20, total: 1, pages: 1 } }));
    const { kemypay } = client(api.baseUrl);
    await kemypay.mobileMoneyPaymentLinks.list({ status: 'active', page: 1 });
    expect(Object.fromEntries(api.calls[0]!.query)).toEqual({ status: 'active', page: '1' });
  });
});
