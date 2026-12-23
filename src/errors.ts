/**
 * Error codes returned by the KemyPay API on the endpoints covered by this SDK, plus the codes raised by the SDK
 * itself before or around a request (those have `status` 0).
 */
export type KemyPayErrorCode =
  // API codes (see https://docs.kemypay.com/guides/errors)
  | 'AUTHENTICATION_REQUIRED'
  | 'AUTHENTICATION_FAILED'
  | 'PUBLISHABLE_KEY_NOT_ALLOWED'
  | 'SECRET_KEY_IN_BROWSER'
  | 'IP_NOT_ALLOWED'
  | 'BUSINESS_ACCOUNT_REQUIRED'
  | 'BUSINESS_NOT_VERIFIED'
  | 'CRYPTO_NOT_ENABLED'
  | 'ACCOUNT_RESTRICTED'
  | 'FORBIDDEN'
  | 'RESOURCE_NOT_FOUND'
  | 'IDEMPOTENCY_CONFLICT'
  | 'PAYMENT_SESSION_CLOSED'
  | 'LIVE_CRYPTO_PRODUCTION_ONLY'
  | 'VALIDATION_ERROR'
  | 'CRYPTO_PAYMENT_FAILED'
  | 'COUNTRY_NOT_SUPPORTED'
  | 'RATE_LIMIT_EXCEEDED'
  | 'OPERATION_FAILED'
  | 'PRICE_UNAVAILABLE'
  | 'INTERNAL_ERROR'
  // Raised by the SDK
  | 'INVALID_API_KEY'
  | 'INVALID_ARGUMENT'
  | 'NETWORK_ERROR'
  | 'TIMEOUT'
  | 'ABORTED'
  | 'API_ERROR'
  // Raised by webhooks.constructEvent
  | 'WEBHOOK_SECRET_MISSING'
  | 'WEBHOOK_SIGNATURE_MISSING'
  | 'WEBHOOK_SIGNATURE_INVALID'
  | 'WEBHOOK_TIMESTAMP_OUTSIDE_TOLERANCE'
  | 'WEBHOOK_PAYLOAD_INVALID'
  // Any code the API may add later
  | (string & {});

export interface KemyPayErrorInit {
  code: KemyPayErrorCode;
  message: string;
  /** HTTP status of the API answer; 0 when no answer was received or the error was raised locally. */
  status?: number;
  /** Request id (`meta.request_id` / `X-Request-ID`): quote it when you contact support. */
  requestId?: string | null;
  /** Extra details sent by the API (invalid fields, `retry_after`, `status`, `reason`…). */
  details?: Record<string, unknown> | null;
  cause?: unknown;
}

/**
 * Base class of every error thrown by the SDK. Match on `code` (stable), not on `message` (may change).
 *
 * It never contains your API key: neither in the message, nor in the details, nor in `toJSON()`.
 */
export class KemyPayError extends Error {
  readonly code: KemyPayErrorCode;
  readonly status: number;
  readonly requestId: string | null;
  readonly details: Record<string, unknown> | null;

  constructor(init: KemyPayErrorInit) {
    super(init.message);
    this.name = new.target.name;
    this.code = init.code;
    this.status = init.status ?? 0;
    this.requestId = init.requestId ?? null;
    this.details = init.details ?? null;
    if (init.cause !== undefined) {
      Object.defineProperty(this, 'cause', { value: init.cause, enumerable: false, configurable: true, writable: true });
    }
    Object.setPrototypeOf(this, new.target.prototype);
  }

  /** Seconds to wait before retrying (`RATE_LIMIT_EXCEEDED`), when the API says so. */
  get retryAfter(): number | null {
    const value = this.details?.['retry_after'];
    if (typeof value === 'number' && Number.isFinite(value)) return value;
    if (typeof value === 'string' && /^\d+(\.\d+)?$/.test(value)) return Number(value);
    return null;
  }

  /** Field errors of a `VALIDATION_ERROR` (field name → message). Empty for other codes. */
  get fieldErrors(): Record<string, string> {
    if (this.code !== 'VALIDATION_ERROR') return {};
    const out: Record<string, string> = {};
    for (const [key, value] of Object.entries(this.details ?? {})) {
      if (typeof value === 'string') out[key] = value;
    }
    return out;
  }

  toJSON(): Record<string, unknown> {
    return {
      name: this.name,
      code: this.code,
      message: this.message,
      status: this.status,
      requestId: this.requestId,
      details: this.details,
    };
  }
}

/** 401: missing, unknown or revoked key, or a publishable key (`pk_…`) given to this server SDK. */
export class AuthenticationError extends KemyPayError {}
/** 403: the key may not do this (IP not allowed, business not verified, crypto not enabled, service not active…). */
export class PermissionError extends KemyPayError {}
/** 404: `RESOURCE_NOT_FOUND`. Check the id and the mode of the key (test or live). */
export class NotFoundError extends KemyPayError {}
/** 409: `IDEMPOTENCY_CONFLICT`, `PAYMENT_SESSION_CLOSED`… The request conflicts with the current state. */
export class ConflictError extends KemyPayError {}
/** 400 / 422: a field is missing or invalid (`fieldErrors`), or an argument was refused by the SDK. */
export class InvalidRequestError extends KemyPayError {}
/** 429: `RATE_LIMIT_EXCEEDED`. Wait `retryAfter` seconds. */
export class RateLimitError extends KemyPayError {}
/** 5xx or an answer that is not a KemyPay envelope. Safe to retry a GET, or a POST with the same reference. */
export class ApiError extends KemyPayError {}
/** No answer: network error, timeout or request cancelled (`code`: `NETWORK_ERROR`, `TIMEOUT`, `ABORTED`). */
export class ConnectionError extends KemyPayError {}

/** Thrown by `webhooks.constructEvent` when a delivery cannot be trusted. Answer `400` and do nothing else. */
export class WebhookSignatureError extends KemyPayError {
  constructor(message: string, code: KemyPayErrorCode = 'WEBHOOK_SIGNATURE_INVALID') {
    super({ code, message });
  }
}

/** Builds the right subclass for an API answer. */
export function errorFromResponse(init: KemyPayErrorInit): KemyPayError {
  const status = init.status ?? 0;
  if (status === 401) return new AuthenticationError(init);
  if (status === 403) return new PermissionError(init);
  if (status === 404) return new NotFoundError(init);
  if (status === 409) return new ConflictError(init);
  if (status === 400 || status === 422) return new InvalidRequestError(init);
  if (status === 429) return new RateLimitError(init);
  return new ApiError(init);
}

export function isKemyPayError(error: unknown): error is KemyPayError {
  return error instanceof KemyPayError;
}
