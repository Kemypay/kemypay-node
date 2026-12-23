import { randomBytes } from 'node:crypto';
import { ConnectionError, KemyPayError, errorFromResponse } from './errors.js';
import { VERSION } from './version.js';

/** Sent as `User-Agent` on every call (Node.js; browsers keep their own). */
export const USER_AGENT = `KemyPay-SDK/node/${VERSION}`;
/** Sent as `X-KemyPay-Client`: shown in the API logs of your KemyPay space. */
export const CLIENT_HEADER = `kemypay-node/${VERSION}`;

export const DEFAULT_BASE_URL = 'https://api.kemypay.com/v1';
export const DEFAULT_TIMEOUT_MS = 30_000;
export const DEFAULT_MAX_RETRIES = 2;
/** First wait before a retry; doubled at each attempt, with jitter. */
const RETRY_BASE_DELAY_MS = 500;
/** Never wait longer than this between two attempts, whatever `Retry-After` says. */
const RETRY_MAX_DELAY_MS = 20_000;

export type FetchLike = (input: string, init: RequestInit) => Promise<Response>;

/** Options you can pass as the last argument of any SDK method. */
export interface RequestOptions {
  /** Cancel the call. */
  signal?: AbortSignal;
  /** Milliseconds before giving up on one attempt. Default: the client's `timeout`. */
  timeout?: number;
  /** Retries allowed for this call. Default: the client's `maxRetries`. */
  maxRetries?: number;
  /** Your own request id (8–64 letters, digits, `-` or `_`), to follow a call end to end. */
  requestId?: string;
}

export interface HttpConfig {
  apiKey: string;
  baseUrl: string;
  timeout: number;
  maxRetries: number;
  fetch: FetchLike;
  /** Waits between retries. Replaced in tests. */
  sleep?: (ms: number, signal?: AbortSignal) => Promise<void>;
}

export interface HttpRequest {
  method: 'GET' | 'POST';
  path: string;
  query?: Record<string, string | number | boolean | undefined | null>;
  body?: unknown;
  /**
   * `true` when sending the same POST again cannot create a second payment (the body carries a `reference` or
   * an `order_id`). Only then is a POST retried after a network error or a 5xx.
   */
  idempotent?: boolean;
  options?: RequestOptions;
}

export interface HttpResponse<T> {
  data: T;
  status: number;
  requestId: string | null;
  /** The `pagination` object of a list, if any. */
  pagination?: unknown;
}

interface Envelope {
  success?: unknown;
  data?: unknown;
  error?: { code?: unknown; message?: unknown; details?: unknown };
  meta?: { request_id?: unknown };
  pagination?: unknown;
}

const REQUEST_ID_PATTERN = /^[A-Za-z0-9_-]{8,64}$/;

/** Random request id, sent in `X-Request-ID` so every error carries an id, even when the API cannot add one. */
export function newRequestId(): string {
  return 'req_' + randomBytes(12).toString('hex');
}

export function defaultSleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(abortedError());
      return;
    }
    const onAbort = (): void => {
      clearTimeout(timer);
      reject(abortedError());
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

function abortedError(): KemyPayError {
  return new ConnectionError({ code: 'ABORTED', message: 'The request was cancelled.' });
}

/** Whether a failed attempt may be sent again. */
export function isRetryable(error: KemyPayError, method: 'GET' | 'POST', idempotent: boolean): boolean {
  // 429: the API refused the call before doing anything, so it is safe for every method.
  if (error.status === 429) return true;
  const transient = error.code === 'NETWORK_ERROR' || error.code === 'TIMEOUT' || error.status >= 500;
  if (!transient) return false;
  // A POST that timed out may have been processed: retry it only if the API deduplicates it.
  return method === 'GET' || idempotent;
}

/** Delay before attempt `attempt + 1`: `Retry-After` when the API gives one, else exponential backoff with jitter. */
export function retryDelay(attempt: number, error: KemyPayError): number {
  const retryAfter = error.retryAfter;
  if (retryAfter !== null && retryAfter >= 0) return Math.min(retryAfter * 1000, RETRY_MAX_DELAY_MS);
  const base = RETRY_BASE_DELAY_MS * 2 ** attempt;
  const jitter = base * 0.25 * Math.random();
  return Math.min(base + jitter, RETRY_MAX_DELAY_MS);
}

export function buildUrl(baseUrl: string, path: string, query?: HttpRequest['query']): string {
  let url = baseUrl.replace(/\/+$/, '') + path;
  if (query) {
    const params = new URLSearchParams();
    for (const [key, value] of Object.entries(query)) {
      if (value !== undefined && value !== null) params.append(key, String(value));
    }
    const qs = params.toString();
    if (qs) url += '?' + qs;
  }
  return url;
}

/** Sends a request (with retries) and returns `data` of a successful envelope, or throws a KemyPayError. */
export async function request<T>(config: HttpConfig, req: HttpRequest): Promise<HttpResponse<T>> {
  const options = req.options ?? {};
  const maxRetries = Math.max(0, Math.floor(options.maxRetries ?? config.maxRetries));
  const sleep = config.sleep ?? defaultSleep;
  if (options.requestId !== undefined && !REQUEST_ID_PATTERN.test(options.requestId)) {
    throw new KemyPayError({
      code: 'INVALID_ARGUMENT',
      message: '`requestId` must be 8 to 64 letters, digits, `-` or `_`.',
    });
  }
  for (let attempt = 0; ; attempt++) {
    try {
      return await sendOnce<T>(config, req, options);
    } catch (error) {
      if (!(error instanceof KemyPayError) || error.code === 'ABORTED') throw error;
      if (attempt >= maxRetries || !isRetryable(error, req.method, req.idempotent === true)) throw error;
      await sleep(retryDelay(attempt, error), options.signal);
    }
  }
}

async function sendOnce<T>(config: HttpConfig, req: HttpRequest, options: RequestOptions): Promise<HttpResponse<T>> {
  if (options.signal?.aborted) throw abortedError();
  const requestId = options.requestId ?? newRequestId();
  const timeout = options.timeout ?? config.timeout;
  const headers: Record<string, string> = {
    Accept: 'application/json',
    Authorization: `Bearer ${config.apiKey}`,
    'User-Agent': USER_AGENT,
    'X-KemyPay-Client': CLIENT_HEADER,
    'X-Request-ID': requestId,
  };
  if (req.body !== undefined) headers['Content-Type'] = 'application/json';

  const controller = new AbortController();
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeout);
  const onAbort = (): void => controller.abort();
  options.signal?.addEventListener('abort', onAbort, { once: true });

  let response: Response;
  let text: string;
  try {
    response = await config.fetch(buildUrl(config.baseUrl, req.path, req.query), {
      method: req.method,
      headers,
      body: req.body === undefined ? undefined : JSON.stringify(req.body),
      signal: controller.signal,
      redirect: 'error',
    });
    text = await response.text();
  } catch (cause) {
    if (options.signal?.aborted) throw abortedError();
    if (timedOut) {
      throw new ConnectionError({
        code: 'TIMEOUT',
        message: `No answer from KemyPay after ${timeout} ms.`,
        requestId,
        cause: sanitizeCause(cause),
      });
    }
    throw new ConnectionError({
      code: 'NETWORK_ERROR',
      message: 'Could not reach KemyPay. Check the network of your server and try again.',
      requestId,
      cause: sanitizeCause(cause),
    });
  } finally {
    clearTimeout(timer);
    options.signal?.removeEventListener('abort', onAbort);
  }

  let envelope: Envelope | null = null;
  try {
    const parsed: unknown = text ? JSON.parse(text) : null;
    envelope = parsed && typeof parsed === 'object' ? (parsed as Envelope) : null;
  } catch {
    envelope = null;
  }
  // Same value in the body and in the X-Request-ID header of every API answer; ours if the API could not answer.
  const id =
    (typeof envelope?.meta?.request_id === 'string' && envelope.meta.request_id) ||
    response.headers.get('X-Request-ID') ||
    requestId;

  if (response.ok && envelope && envelope.success !== false && 'data' in envelope) {
    const out: HttpResponse<T> = { data: envelope.data as T, status: response.status, requestId: id };
    if ('pagination' in envelope) out.pagination = envelope.pagination;
    return out;
  }

  const details: Record<string, unknown> | null =
    envelope?.error?.details && typeof envelope.error.details === 'object' && !Array.isArray(envelope.error.details)
      ? { ...(envelope.error.details as Record<string, unknown>) }
      : null;
  // 429 without details.retry_after: fall back on the Retry-After header.
  const retryAfterHeader = response.headers.get('Retry-After');
  const withRetry =
    response.status === 429 && retryAfterHeader && /^\d+$/.test(retryAfterHeader) && details?.['retry_after'] === undefined
      ? { ...(details ?? {}), retry_after: Number(retryAfterHeader) }
      : details;

  const err = envelope?.error;
  if (err && typeof err.code === 'string') {
    throw errorFromResponse({
      code: err.code,
      message: typeof err.message === 'string' ? redact(err.message, config.apiKey) : 'The request was refused.',
      status: response.status,
      requestId: id,
      details: withRetry,
    });
  }
  throw errorFromResponse({
    code: 'API_ERROR',
    message: `Unexpected answer from KemyPay (HTTP ${response.status}).`,
    status: response.status,
    requestId: id,
    details: withRetry,
  });
}

/** Removes the API key from a text, just in case a proxy echoes the request. */
function redact(text: string, apiKey: string): string {
  return apiKey && text.includes(apiKey) ? text.split(apiKey).join('sk_***') : text;
}

/** Keeps the low-level error (for debugging) without request objects that may hold headers. */
function sanitizeCause(cause: unknown): unknown {
  if (cause instanceof Error) {
    const copy = new Error(cause.message);
    copy.name = cause.name;
    const code = (cause as { code?: unknown }).code;
    if (typeof code === 'string') (copy as { code?: string }).code = code;
    return copy;
  }
  return undefined;
}
