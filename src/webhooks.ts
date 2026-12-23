import { createHmac, timingSafeEqual } from 'node:crypto';
import { WebhookSignatureError } from './errors.js';
import type { KemyPayEvent } from './types.js';

/** Deliveries whose timestamp is further than this from now are refused, to block replayed requests. */
export const DEFAULT_TOLERANCE_SECONDS = 300;

/** The name of the header that carries the signature (Node.js lowercases it: `x-kemypay-signature`). */
export const SIGNATURE_HEADER = 'X-KemyPay-Signature';

export type WebhookPayload = string | Buffer | Uint8Array;
export type SignatureHeaderValue = string | string[] | null | undefined;

export interface ParsedSignatureHeader {
  timestamp: number | null;
  signatures: string[];
}

/** Parses `t=1766401200,v1=abc…` (several `v1` are allowed, during a secret rotation for example). */
export function parseSignatureHeader(header: SignatureHeaderValue): ParsedSignatureHeader {
  const raw = Array.isArray(header) ? header.join(',') : String(header ?? '');
  const parsed: ParsedSignatureHeader = { timestamp: null, signatures: [] };
  for (const item of raw.split(',')) {
    const index = item.indexOf('=');
    if (index < 0) continue;
    const key = item.slice(0, index).trim();
    const value = item.slice(index + 1).trim();
    if (key === 't' && /^\d{1,12}$/.test(value)) parsed.timestamp = Number(value);
    if (key === 'v1' && /^[0-9a-fA-F]{64}$/.test(value)) parsed.signatures.push(value.toLowerCase());
  }
  return parsed;
}

function toBuffer(payload: WebhookPayload): Buffer {
  if (typeof payload === 'string') return Buffer.from(payload, 'utf8');
  if (Buffer.isBuffer(payload)) return payload;
  return Buffer.from(payload.buffer, payload.byteOffset, payload.byteLength);
}

/** The `v1` signature KemyPay computes: HMAC-SHA256 of `"<timestamp>.<raw body>"` with your endpoint secret. */
export function computeSignature(payload: WebhookPayload, timestamp: number, secret: string): string {
  return createHmac('sha256', secret).update(`${timestamp}.`, 'utf8').update(toBuffer(payload)).digest('hex');
}

export interface ConstructEventOptions {
  /** Current time in seconds (tests). Default: now. */
  now?: number;
}

/**
 * Checks the signature and the age of a webhook delivery, then returns the parsed event.
 *
 * @param payload          the RAW body, exactly as received (Buffer or string). Never a re-encoded JSON.
 * @param signatureHeader  the value of `X-KemyPay-Signature` (`req.headers['x-kemypay-signature']`).
 * @param secret           the signing secret of your endpoint (`whsec_…`).
 * @param tolerance        maximum age in seconds, 300 (5 minutes) by default.
 * @throws WebhookSignatureError when the delivery cannot be trusted: answer `400` and ignore it.
 */
export function constructEvent(
  payload: WebhookPayload,
  signatureHeader: SignatureHeaderValue,
  secret: string,
  tolerance: number = DEFAULT_TOLERANCE_SECONDS,
  options: ConstructEventOptions = {},
): KemyPayEvent {
  if (typeof secret !== 'string' || secret === '') {
    throw new WebhookSignatureError(
      'No webhook secret given. Copy the signing secret (whsec_…) of your endpoint from Developers → Webhooks.',
      'WEBHOOK_SECRET_MISSING',
    );
  }
  if (typeof payload !== 'string' && !(payload instanceof Uint8Array)) {
    throw new WebhookSignatureError(
      'The payload must be the raw body (Buffer or string), not a parsed object. With Express, use express.raw({ type: "application/json" }) on the webhook route.',
      'WEBHOOK_PAYLOAD_INVALID',
    );
  }
  const { timestamp, signatures } = parseSignatureHeader(signatureHeader);
  if (timestamp === null || signatures.length === 0) {
    throw new WebhookSignatureError(
      `Missing or malformed ${SIGNATURE_HEADER} header (expected "t=<timestamp>,v1=<signature>").`,
      'WEBHOOK_SIGNATURE_MISSING',
    );
  }
  const now = options.now ?? Math.floor(Date.now() / 1000);
  if (!Number.isFinite(tolerance) || tolerance < 0) tolerance = DEFAULT_TOLERANCE_SECONDS;
  if (Math.abs(now - timestamp) > tolerance) {
    throw new WebhookSignatureError(
      `The delivery timestamp is more than ${tolerance} seconds away from now: replayed or delayed delivery. Check the clock of your server.`,
      'WEBHOOK_TIMESTAMP_OUTSIDE_TOLERANCE',
    );
  }
  const body = toBuffer(payload);
  const expected = Buffer.from(computeSignature(body, timestamp, secret), 'hex');
  let valid = false;
  for (const signature of signatures) {
    const given = Buffer.from(signature, 'hex');
    // Every candidate is compared, in constant time, so the time taken says nothing about the right one.
    if (given.length === expected.length && timingSafeEqual(given, expected)) valid = true;
  }
  if (!valid) {
    throw new WebhookSignatureError(
      'Signature mismatch. Check the secret (test and live endpoints have different secrets) and that you pass the raw body.',
      'WEBHOOK_SIGNATURE_INVALID',
    );
  }
  let event: unknown;
  try {
    event = JSON.parse(body.toString('utf8'));
  } catch {
    throw new WebhookSignatureError('The body is signed but is not valid JSON.', 'WEBHOOK_PAYLOAD_INVALID');
  }
  if (!event || typeof event !== 'object' || typeof (event as { type?: unknown }).type !== 'string') {
    throw new WebhookSignatureError('The body is signed but is not a KemyPay event.', 'WEBHOOK_PAYLOAD_INVALID');
  }
  return event as KemyPayEvent;
}

export interface TestHeaderParams {
  payload: WebhookPayload;
  secret: string;
  /** Seconds. Default: now. */
  timestamp?: number;
}

/** Builds a valid `X-KemyPay-Signature` value, to test your webhook handler without KemyPay. */
export function generateTestHeaderString(params: TestHeaderParams): string {
  const timestamp = params.timestamp ?? Math.floor(Date.now() / 1000);
  return `t=${timestamp},v1=${computeSignature(params.payload, timestamp, params.secret)}`;
}

/** `kemypay.webhooks`: verification of webhook deliveries. Works without an API key. */
export const webhooks = {
  constructEvent,
  computeSignature,
  parseSignatureHeader,
  generateTestHeaderString,
  DEFAULT_TOLERANCE_SECONDS,
  SIGNATURE_HEADER,
} as const;

export type Webhooks = typeof webhooks;
