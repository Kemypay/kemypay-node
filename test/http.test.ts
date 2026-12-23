import { afterEach, describe, expect, it } from 'vitest';
import {
  ApiError,
  AuthenticationError,
  ConflictError,
  ConnectionError,
  InvalidRequestError,
  KemyPay,
  KemyPayError,
  NotFoundError,
  PermissionError,
  RateLimitError,
  VERSION,
} from '../src';
import { SESSION, TEST_KEY, client, fail, fakeApi, ok } from './helpers';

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

describe('HTTP layer', () => {
  it('sends the auth, User-Agent, client and request id headers', async () => {
    api = await fakeApi(() => ok(SESSION));
    const { kemypay } = client(api.baseUrl);
    await kemypay.paymentSessions.retrieve(SESSION.id);
    const h = api.calls[0]!.headers;
    expect(h['authorization']).toBe(`Bearer ${TEST_KEY}`);
    expect(h['user-agent']).toBe(`KemyPay-SDK/node/${VERSION}`);
    expect(h['x-kemypay-client']).toBe(`kemypay-node/${VERSION}`);
    expect(h['x-request-id']).toMatch(/^req_[0-9a-f]{24}$/);
    expect(h['accept']).toBe('application/json');
    expect(h['content-type']).toBeUndefined();
  });

  it('sends JSON with Content-Type on POST and keeps amounts as strings', async () => {
    api = await fakeApi(() => ({ ...ok(SESSION), status: 201 }));
    const { kemypay } = client(api.baseUrl);
    await kemypay.paymentSessions.create({ amount: '49.00', currency: 'USD' });
    expect(api.calls[0]!.headers['content-type']).toBe('application/json');
    expect(api.calls[0]!.body).toEqual({ amount: '49.00', currency: 'USD' });
  });

  it('accepts a base URL with a trailing slash', async () => {
    api = await fakeApi(() => ok(SESSION));
    const { kemypay } = client(api.baseUrl + '/');
    await kemypay.paymentSessions.retrieve(SESSION.id);
    expect(api.calls[0]!.path).toBe(`/v1/payment-sessions/${SESSION.id}`);
  });

  it('uses the request id you give, and refuses a malformed one', async () => {
    api = await fakeApi(() => ok(SESSION));
    const { kemypay } = client(api.baseUrl);
    await kemypay.paymentSessions.retrieve(SESSION.id, { requestId: 'order-1042-check' });
    expect(api.calls[0]!.headers['x-request-id']).toBe('order-1042-check');
    const error = await catchError(kemypay.paymentSessions.retrieve(SESSION.id, { requestId: 'bad id!' }));
    expect(error.code).toBe('INVALID_ARGUMENT');
    expect(api.calls).toHaveLength(1);
  });

  it.each([
    [401, 'AUTHENTICATION_FAILED', AuthenticationError],
    [403, 'IP_NOT_ALLOWED', PermissionError],
    [404, 'RESOURCE_NOT_FOUND', NotFoundError],
    [409, 'IDEMPOTENCY_CONFLICT', ConflictError],
    [422, 'VALIDATION_ERROR', InvalidRequestError],
    [429, 'RATE_LIMIT_EXCEEDED', RateLimitError],
    [500, 'INTERNAL_ERROR', ApiError],
  ])('maps HTTP %i %s to a typed error', async (status, code, Type) => {
    api = await fakeApi(() => fail(status, code, 'Explained by the API.', { field: 'why' }));
    const { kemypay } = client(api.baseUrl, { maxRetries: 0 });
    const error = await catchError(kemypay.paymentSessions.retrieve(SESSION.id));
    expect(error).toBeInstanceOf(Type);
    expect(error).toBeInstanceOf(KemyPayError);
    expect(error.code).toBe(code);
    expect(error.status).toBe(status);
    expect(error.message).toBe('Explained by the API.');
    expect(error.details).toEqual({ field: 'why' });
    expect(error.requestId).toBe('req_api_err1');
    expect(error.name).toBe(Type.name);
  });

  it('gives field errors of a VALIDATION_ERROR', async () => {
    api = await fakeApi(() => fail(422, 'VALIDATION_ERROR', 'Some fields are invalid.', { amount: 'Too many decimals.', currency: 'Unknown.' }));
    const { kemypay } = client(api.baseUrl);
    const error = await catchError(kemypay.paymentSessions.create({ amount: '1.001', currency: 'USD' }));
    expect(error.fieldErrors).toEqual({ amount: 'Too many decimals.', currency: 'Unknown.' });
    expect(new KemyPayError({ code: 'FORBIDDEN', message: 'x', details: { a: 'b' } }).fieldErrors).toEqual({});
  });

  it('falls back on the X-Request-ID header, then on its own id', async () => {
    api = await fakeApi((_req, i) =>
      i === 0
        ? { status: 404, raw: '{"success":false,"error":{"code":"RESOURCE_NOT_FOUND","message":"No."}}', headers: { 'X-Request-ID': 'hdr_request_1' } }
        : { status: 404, raw: 'Not found' },
    );
    const { kemypay } = client(api.baseUrl, { maxRetries: 0 });
    expect((await catchError(kemypay.paymentSessions.retrieve('a'))).requestId).toBe('hdr_request_1');
    const second = await catchError(kemypay.paymentSessions.retrieve('b'));
    expect(second.requestId).toBe(api.calls[1]!.headers['x-request-id']);
  });

  it('turns a non-JSON answer into API_ERROR', async () => {
    api = await fakeApi(() => ({ status: 502, raw: '<html>Bad gateway</html>' }));
    const { kemypay } = client(api.baseUrl, { maxRetries: 0 });
    const error = await catchError(kemypay.paymentSessions.retrieve(SESSION.id));
    expect(error).toBeInstanceOf(ApiError);
    expect(error.code).toBe('API_ERROR');
    expect(error.status).toBe(502);
  });

  it('never puts the secret key in an error, even if the API echoes it', async () => {
    api = await fakeApi(() => fail(401, 'AUTHENTICATION_FAILED', `Unknown key ${TEST_KEY}`));
    const { kemypay } = client(api.baseUrl);
    const error = await catchError(kemypay.paymentSessions.retrieve(SESSION.id));
    expect(error.message).not.toContain(TEST_KEY);
    expect(JSON.stringify(error)).not.toContain(TEST_KEY);
    expect(String(error.stack)).not.toContain(TEST_KEY);
  });

  describe('retries', () => {
    it('retries a GET on 5xx with growing waits, then succeeds', async () => {
      api = await fakeApi((_r, i) => (i < 2 ? fail(503, 'INTERNAL_ERROR') : ok(SESSION)));
      const { kemypay, sleeps } = client(api.baseUrl);
      const session = await kemypay.paymentSessions.retrieve(SESSION.id);
      expect(session.id).toBe(SESSION.id);
      expect(api.calls).toHaveLength(3);
      expect(sleeps).toHaveLength(2);
      expect(sleeps[1]!).toBeGreaterThan(sleeps[0]!);
      // a fresh request id per attempt
      expect(api.calls[0]!.headers['x-request-id']).not.toBe(api.calls[1]!.headers['x-request-id']);
    });

    it('stops after maxRetries and throws the last error', async () => {
      api = await fakeApi(() => fail(500, 'INTERNAL_ERROR'));
      const { kemypay } = client(api.baseUrl, { maxRetries: 1 });
      const error = await catchError(kemypay.paymentSessions.retrieve(SESSION.id));
      expect(error.status).toBe(500);
      expect(api.calls).toHaveLength(2);
    });

    it('per-call maxRetries overrides the client setting', async () => {
      api = await fakeApi(() => fail(500, 'INTERNAL_ERROR'));
      const { kemypay } = client(api.baseUrl, { maxRetries: 3 });
      await catchError(kemypay.paymentSessions.retrieve(SESSION.id, { maxRetries: 0 }));
      expect(api.calls).toHaveLength(1);
    });

    it('never retries a 4xx other than 429', async () => {
      api = await fakeApi(() => fail(422, 'VALIDATION_ERROR'));
      const { kemypay } = client(api.baseUrl);
      await catchError(kemypay.paymentSessions.retrieve(SESSION.id));
      expect(api.calls).toHaveLength(1);
    });

    it('retries a 429, waiting details.retry_after seconds', async () => {
      api = await fakeApi((_r, i) => (i === 0 ? fail(429, 'RATE_LIMIT_EXCEEDED', 'Slow down.', { retry_after: 2 }) : ok(SESSION)));
      const { kemypay, sleeps } = client(api.baseUrl);
      await kemypay.paymentSessions.cancel(SESSION.id); // even a POST: nothing was done
      expect(api.calls).toHaveLength(2);
      expect(sleeps).toEqual([2000]);
    });

    it('reads the Retry-After header when details has no retry_after', async () => {
      api = await fakeApi((_r, i) => (i === 0 ? fail(429, 'RATE_LIMIT_EXCEEDED', 'Slow down.', undefined, { 'Retry-After': '3' }) : ok(SESSION)));
      const { kemypay, sleeps } = client(api.baseUrl);
      await kemypay.paymentSessions.retrieve(SESSION.id);
      expect(sleeps).toEqual([3000]);
    });

    it('exposes retryAfter on a RateLimitError', async () => {
      api = await fakeApi(() => fail(429, 'RATE_LIMIT_EXCEEDED', 'Slow down.', { retry_after: 7 }));
      const { kemypay } = client(api.baseUrl, { maxRetries: 0 });
      const error = await catchError(kemypay.paymentSessions.retrieve(SESSION.id));
      expect(error).toBeInstanceOf(RateLimitError);
      expect(error.retryAfter).toBe(7);
    });

    it('does NOT retry a POST without reference after a 5xx (it could charge twice)', async () => {
      api = await fakeApi(() => fail(503, 'INTERNAL_ERROR'));
      const { kemypay } = client(api.baseUrl);
      await catchError(kemypay.paymentSessions.create({ amount: '49.00', currency: 'USD' }));
      expect(api.calls).toHaveLength(1);
    });

    it('retries a POST that carries a reference (the API deduplicates it)', async () => {
      api = await fakeApi((_r, i) => (i === 0 ? fail(503, 'INTERNAL_ERROR') : { ...ok(SESSION), status: 201 }));
      const { kemypay } = client(api.baseUrl);
      await kemypay.paymentSessions.create({ amount: '49.00', currency: 'USD', reference: 'order-1042' });
      expect(api.calls).toHaveLength(2);
      expect(api.calls[1]!.body).toEqual(api.calls[0]!.body);
    });

    it('retries after a network error', async () => {
      let n = 0;
      const flaky: typeof fetch = async (input, init) => {
        n++;
        if (n === 1) throw new TypeError('fetch failed');
        return fetch(input, init);
      };
      api = await fakeApi(() => ok(SESSION));
      const { kemypay } = client(api.baseUrl, { fetch: flaky });
      await kemypay.paymentSessions.retrieve(SESSION.id);
      expect(n).toBe(2);
    });
  });

  it('throws NETWORK_ERROR (ConnectionError) when KemyPay cannot be reached', async () => {
    const down: typeof fetch = async () => {
      throw new TypeError('fetch failed');
    };
    const { kemypay } = client('http://127.0.0.1:9/v1', { fetch: down, maxRetries: 0 });
    const error = await catchError(kemypay.paymentSessions.retrieve(SESSION.id));
    expect(error).toBeInstanceOf(ConnectionError);
    expect(error.code).toBe('NETWORK_ERROR');
    expect(error.status).toBe(0);
    expect(error.requestId).toMatch(/^req_/);
  });

  it('throws TIMEOUT after the configured delay', async () => {
    api = await fakeApi(() => ({ ...ok(SESSION), delayMs: 500 }));
    const { kemypay } = client(api.baseUrl, { timeout: 50, maxRetries: 0 });
    const error = await catchError(kemypay.paymentSessions.retrieve(SESSION.id));
    expect(error.code).toBe('TIMEOUT');
    expect(error).toBeInstanceOf(ConnectionError);
  });

  it('per-call timeout overrides the client one', async () => {
    api = await fakeApi(() => ({ ...ok(SESSION), delayMs: 300 }));
    const { kemypay } = client(api.baseUrl, { timeout: 10_000, maxRetries: 0 });
    const error = await catchError(kemypay.paymentSessions.retrieve(SESSION.id, { timeout: 30 }));
    expect(error.code).toBe('TIMEOUT');
  });

  it('throws ABORTED when the signal is aborted, without retrying', async () => {
    api = await fakeApi(() => ({ ...ok(SESSION), delayMs: 500 }));
    const { kemypay } = client(api.baseUrl);
    const controller = new AbortController();
    setTimeout(() => controller.abort(), 30);
    const error = await catchError(kemypay.paymentSessions.retrieve(SESSION.id, { signal: controller.signal }));
    expect(error.code).toBe('ABORTED');
    expect(api.calls).toHaveLength(1);
    const already = new AbortController();
    already.abort();
    expect((await catchError(kemypay.paymentSessions.retrieve(SESSION.id, { signal: already.signal }))).code).toBe('ABORTED');
  });

  it('uses the fetch you give', async () => {
    const seen: string[] = [];
    const custom: typeof fetch = async (input) => {
      seen.push(String(input));
      return new Response(JSON.stringify({ success: true, data: SESSION }), { status: 200 });
    };
    const kemypay = new KemyPay(TEST_KEY, { fetch: custom });
    await kemypay.paymentSessions.retrieve(SESSION.id);
    expect(seen).toEqual([`https://api.kemypay.com/v1/payment-sessions/${SESSION.id}`]);
  });
});
