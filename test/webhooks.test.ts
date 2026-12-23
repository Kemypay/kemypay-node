import { createHmac } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import {
  KemyPay,
  WebhookSignatureError,
  computeSignature,
  constructEvent,
  generateTestHeaderString,
  parseSignatureHeader,
  webhooks,
  type KemyPayEvent,
} from '../src';
import { SESSION } from './helpers';

const SECRET = 'whsec_test_0000000000000000000000000000';
const NOW = 1_766_401_200;
const EVENT = {
  id: 'evt_ps_6f1c0c3e8f0a4a579a0e1f4c3b2a9d10_completed',
  type: 'payment_session.completed',
  created_at: '2026-12-22T10:07:41+00:00',
  data: { ...SESSION, status: 'completed', payment: { method: 'crypto', mobile_money_payment: null, crypto_status: 'paid' } },
  mode: 'test',
};
const BODY = JSON.stringify(EVENT);

function header(body: string | Buffer = BODY, t = NOW, secret = SECRET): string {
  // Same algorithm as the docs: HMAC-SHA256 of "<t>.<raw body>" with the endpoint secret, hex
  const sig = createHmac('sha256', secret).update(`${t}.`).update(body).digest('hex');
  return `t=${t},v1=${sig}`;
}

function catchError(fn: () => unknown): WebhookSignatureError {
  try {
    fn();
  } catch (error) {
    return error as WebhookSignatureError;
  }
  throw new Error('expected an error');
}

describe('webhooks.constructEvent', () => {
  it('returns the event for a valid string body', () => {
    const event = constructEvent(BODY, header(), SECRET, 300, { now: NOW });
    expect(event.id).toBe(EVENT.id);
    expect(event.type).toBe('payment_session.completed');
  });

  it('accepts a Buffer and a Uint8Array (the raw body)', () => {
    const buf = Buffer.from(BODY, 'utf8');
    expect(constructEvent(buf, header(), SECRET, 300, { now: NOW }).id).toBe(EVENT.id);
    expect(constructEvent(new Uint8Array(buf), header(), SECRET, 300, { now: NOW }).id).toBe(EVENT.id);
  });

  it('handles non-ASCII bodies byte for byte', () => {
    const body = JSON.stringify({ ...EVENT, data: { ...EVENT.data, description: 'Café ☕ 日本' } });
    expect(constructEvent(Buffer.from(body), header(body), SECRET, 300, { now: NOW }).type).toBe('payment_session.completed');
  });

  it('narrows data with event.type (typing)', () => {
    const event: KemyPayEvent = constructEvent(BODY, header(), SECRET, 300, { now: NOW });
    if (event.type === 'payment_session.completed') {
      expect(event.data.reference).toBe('order-1042');
      expect(event.data.payment?.crypto_status).toBe('paid');
    } else {
      expect.fail('wrong type');
    }
  });

  it('refuses a modified body', () => {
    const error = catchError(() => constructEvent(BODY.replace('49.00', '0.01'), header(), SECRET, 300, { now: NOW }));
    expect(error).toBeInstanceOf(WebhookSignatureError);
    expect(error.code).toBe('WEBHOOK_SIGNATURE_INVALID');
  });

  it('refuses a re-encoded JSON (whitespace changes the signature)', () => {
    const reencoded = JSON.stringify(EVENT, null, 2);
    expect(catchError(() => constructEvent(reencoded, header(), SECRET, 300, { now: NOW })).code).toBe('WEBHOOK_SIGNATURE_INVALID');
  });

  it('refuses the wrong secret', () => {
    expect(catchError(() => constructEvent(BODY, header(BODY, NOW, 'whsec_other'), SECRET, 300, { now: NOW })).code).toBe(
      'WEBHOOK_SIGNATURE_INVALID',
    );
  });

  it('refuses a delivery older than 5 minutes, and one too far in the future', () => {
    expect(constructEvent(BODY, header(BODY, NOW - 300), SECRET, undefined, { now: NOW }).id).toBe(EVENT.id);
    expect(catchError(() => constructEvent(BODY, header(BODY, NOW - 301), SECRET, undefined, { now: NOW })).code).toBe(
      'WEBHOOK_TIMESTAMP_OUTSIDE_TOLERANCE',
    );
    expect(catchError(() => constructEvent(BODY, header(BODY, NOW + 301), SECRET, undefined, { now: NOW })).code).toBe(
      'WEBHOOK_TIMESTAMP_OUTSIDE_TOLERANCE',
    );
  });

  it('honours a custom tolerance', () => {
    expect(catchError(() => constructEvent(BODY, header(BODY, NOW - 61), SECRET, 60, { now: NOW })).code).toBe(
      'WEBHOOK_TIMESTAMP_OUTSIDE_TOLERANCE',
    );
    expect(constructEvent(BODY, header(BODY, NOW - 3000), SECRET, 3600, { now: NOW }).id).toBe(EVENT.id);
  });

  it('uses the real clock by default', () => {
    const t = Math.floor(Date.now() / 1000);
    expect(constructEvent(BODY, header(BODY, t), SECRET).id).toBe(EVENT.id);
    expect(catchError(() => constructEvent(BODY, header(BODY, t - 600), SECRET)).code).toBe('WEBHOOK_TIMESTAMP_OUTSIDE_TOLERANCE');
  });

  it('accepts any of several v1 signatures, and a header given as an array', () => {
    const good = header().split('v1=')[1]!;
    const multi = `t=${NOW},v1=${'0'.repeat(64)},v1=${good}`;
    expect(constructEvent(BODY, multi, SECRET, 300, { now: NOW }).id).toBe(EVENT.id);
    expect(constructEvent(BODY, [`t=${NOW}`, `v1=${good}`], SECRET, 300, { now: NOW }).id).toBe(EVENT.id);
    expect(constructEvent(BODY, ` t=${NOW} , v1=${good.toUpperCase()} `, SECRET, 300, { now: NOW }).id).toBe(EVENT.id);
  });

  it('refuses a missing or malformed header', () => {
    for (const bad of [undefined, null, '', 'garbage', `t=${NOW}`, `v1=${'a'.repeat(64)}`, `t=abc,v1=${'a'.repeat(64)}`, `t=${NOW},v1=xyz`]) {
      expect(catchError(() => constructEvent(BODY, bad as string, SECRET, 300, { now: NOW })).code).toBe('WEBHOOK_SIGNATURE_MISSING');
    }
  });

  it('refuses a missing secret', () => {
    expect(catchError(() => constructEvent(BODY, header(), '', 300, { now: NOW })).code).toBe('WEBHOOK_SECRET_MISSING');
    expect(catchError(() => constructEvent(BODY, header(), undefined as never, 300, { now: NOW })).code).toBe('WEBHOOK_SECRET_MISSING');
  });

  it('refuses a parsed object, explaining the raw body', () => {
    const error = catchError(() => constructEvent(EVENT as never, header(), SECRET, 300, { now: NOW }));
    expect(error.code).toBe('WEBHOOK_PAYLOAD_INVALID');
    expect(error.message).toMatch(/raw body/);
  });

  it('refuses a signed body that is not a KemyPay event', () => {
    expect(catchError(() => constructEvent('not json', header('not json'), SECRET, 300, { now: NOW })).code).toBe('WEBHOOK_PAYLOAD_INVALID');
    expect(catchError(() => constructEvent('[1,2]', header('[1,2]'), SECRET, 300, { now: NOW })).code).toBe('WEBHOOK_PAYLOAD_INVALID');
  });

  it('never puts the secret in the error', () => {
    const error = catchError(() => constructEvent(BODY, header(BODY, NOW, 'whsec_x'), SECRET, 300, { now: NOW }));
    expect(error.message).not.toContain(SECRET);
    expect(JSON.stringify(error)).not.toContain(SECRET);
  });
});

describe('webhook helpers', () => {
  it('computeSignature matches the documented algorithm', () => {
    const expected = createHmac('sha256', SECRET).update(`${NOW}.${BODY}`).digest('hex');
    expect(computeSignature(BODY, NOW, SECRET)).toBe(expected);
    expect(computeSignature(Buffer.from(BODY), NOW, SECRET)).toBe(expected);
  });

  it('generateTestHeaderString builds a header that constructEvent accepts', () => {
    const h = generateTestHeaderString({ payload: BODY, secret: SECRET, timestamp: NOW });
    expect(h).toBe(header());
    const fresh = generateTestHeaderString({ payload: BODY, secret: SECRET });
    expect(constructEvent(BODY, fresh, SECRET).id).toBe(EVENT.id);
  });

  it('parseSignatureHeader extracts the timestamp and the signatures', () => {
    expect(parseSignatureHeader(`t=${NOW},v1=${'A'.repeat(64)},v0=zzz`)).toEqual({ timestamp: NOW, signatures: ['a'.repeat(64)] });
  });

  it('is reachable from the class, an instance and the module', () => {
    expect(KemyPay.webhooks.constructEvent).toBe(constructEvent);
    expect(new KemyPay('sk_test_x1').webhooks.constructEvent).toBe(constructEvent);
    expect(webhooks.DEFAULT_TOLERANCE_SECONDS).toBe(300);
  });
});
