import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { KemyPay, type KemyPayConfig } from '../src';

export const TEST_KEY = 'sk_test_fake_FAKEKEY000000000000000000000000';

export interface Recorded {
  method: string;
  url: string;
  path: string;
  query: URLSearchParams;
  headers: IncomingMessage['headers'];
  body: unknown;
}

export type Reply = { status?: number; body?: unknown; raw?: string; headers?: Record<string, string>; delayMs?: number };
export type Handler = (req: Recorded, index: number) => Reply | Promise<Reply>;

/** A fake KemyPay API on 127.0.0.1 (random port): no real network, no real key. */
export async function fakeApi(handler: Handler): Promise<{ baseUrl: string; calls: Recorded[]; close: () => Promise<void> }> {
  const calls: Recorded[] = [];
  const server: Server = createServer(async (req: IncomingMessage, res: ServerResponse) => {
    const chunks: Buffer[] = [];
    for await (const chunk of req) chunks.push(chunk as Buffer);
    const text = Buffer.concat(chunks).toString('utf8');
    const url = new URL(req.url ?? '/', 'http://127.0.0.1');
    const recorded: Recorded = {
      method: req.method ?? '',
      url: req.url ?? '',
      path: url.pathname,
      query: url.searchParams,
      headers: req.headers,
      body: text ? JSON.parse(text) : undefined,
    };
    calls.push(recorded);
    const reply = await handler(recorded, calls.length - 1);
    if (reply.delayMs) await new Promise((r) => setTimeout(r, reply.delayMs));
    if (res.destroyed) return;
    res.writeHead(reply.status ?? 200, { 'Content-Type': 'application/json', ...(reply.headers ?? {}) });
    res.end(reply.raw ?? JSON.stringify(reply.body ?? {}));
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as AddressInfo;
  return {
    baseUrl: `http://127.0.0.1:${port}/v1`,
    calls,
    close: () =>
      new Promise<void>((resolve) => {
        server.closeAllConnections?.();
        server.close(() => resolve());
      }),
  };
}

export function ok(data: unknown, extra: Record<string, unknown> = {}): Reply {
  return { status: 200, body: { success: true, data, meta: { request_id: 'req_api_0001', mode: 'test' }, ...extra } };
}

export function fail(status: number, code: string, message = 'Refused.', details?: Record<string, unknown>, headers?: Record<string, string>): Reply {
  return {
    status,
    headers,
    body: { success: false, error: { code, message, ...(details ? { details } : {}) }, meta: { request_id: 'req_api_err1' } },
  };
}

/** A client pointed at the fake API, with instant retries. */
export function client(baseUrl: string, config: KemyPayConfig = {}): { kemypay: KemyPay; sleeps: number[] } {
  const kemypay = new KemyPay(TEST_KEY, { baseUrl, ...config });
  const sleeps: number[] = [];
  (kemypay as unknown as { _http: { sleep: (ms: number) => Promise<void> } })._http.sleep = async (ms: number) => {
    sleeps.push(ms);
  };
  return { kemypay, sleeps };
}

export const SESSION = {
  id: '6f1c0c3e-8f0a-4a57-9a0e-1f4c3b2a9d10',
  object: 'payment_session',
  status: 'open',
  amount: '49.00',
  currency: 'USD',
  description: 'Acme Pro, 1 year',
  methods: ['crypto', 'mobile_money'],
  service_code: null,
  reference: 'order-1042',
  customer_email: null,
  metadata: { order_id: '1042' },
  return_url: 'https://shop.example.com/thanks',
  cancel_url: 'https://shop.example.com/cart',
  client_secret: '6f1c0c3e-8f0a-4a57-9a0e-1f4c3b2a9d10_secret_1766398800_Xk3pQ',
  url: 'https://kemypay.com/pay/session/6f1c0c3e-8f0a-4a57-9a0e-1f4c3b2a9d10?t=abc',
  payment: null,
  mode: 'test',
  created_at: '2026-12-22T10:05:00+00:00',
  expires_at: '2026-12-22T10:20:00+00:00',
  completed_at: null,
  cancelled_at: null,
  expired_at: null,
};

export const CRYPTO_PAYMENT = {
  id: '019b3c2e-7a41-7d10-9c3e-5f2a8b6d1e40',
  order_id: 'order-2026-12-20-0001',
  service_code: null,
  link_id: null,
  status: 'created',
  is_final: false,
  currency: 'USDT',
  network: 'TRON',
  address: 'TQx8sV3mKp2nR7wYc4bJ6dF9eH1gL5aZt',
  amount: '25.000000',
  network_fee: '1.000000',
  amount_to_pay: '26.000000',
  amount_received: '0.000000',
  fee: '0.000000',
  network_fee_charged: '0.000000',
  underpaid_tolerance_percent: '0.50',
  expires_at: '2026-12-20T10:30:00+00:00',
  paid_at: null,
  created_at: '2026-12-20T10:00:00+00:00',
  checkout_url: 'https://pay.kemypay.com/pay/crypto/019b3c2e-7a41-7d10-9c3e-5f2a8b6d1e40',
};

export const COLLECTION = {
  code: '019a9c41-7e2d-4b8f-a1c3-5d6e7f8a9b0c',
  reference: 'order-1043',
  service_code: '019a8f2e-4c1b-7d3a-9e55-2b6f0c1d8a47',
  status: 'processing',
  country: 'KEN',
  operator: 'MPESA_KEN',
  phone_number: '254712345789',
  currency: 'KES',
  value: '1500.00',
  amount: '1500.00',
  fee: '45.00',
  fee_bearer: 'merchant',
  net_amount: '1455.00',
  description: 'Acme Pro',
  metadata: {},
  failure_code: null,
  failure_message: null,
  operator_transaction_id: null,
  callback_url: null,
  payment_link: null,
  created_at: '2026-12-22T10:00:00+00:00',
  completed_at: null,
};

export const PAYMENT_LINK = {
  code: '8d12edd8-7996-49cf-8de0-45456820a30e',
  url: 'https://kemypay.com/pay/8d12edd8-7996-49cf-8de0-45456820a30e',
  service_code: '019a8f2e-4c1b-7d3a-9e55-2b6f0c1d8a47',
  status: 'active',
  amount: '1500.00',
  currency: 'KES',
  country: null,
  description: 'Invoice 1042',
  reference: 'INV-1042',
  fee_bearer: 'merchant',
  customer_email: null,
  customer_name: null,
  notify_customer: false,
  callback_url: null,
  metadata: {},
  attempts: 0,
  payment: null,
  created_at: '2026-12-22T10:00:00+00:00',
  expires_at: '2026-12-23T10:00:00+00:00',
  paid_at: null,
};
