import { InvalidRequestError } from '../errors.js';
import type { HttpConfig, HttpRequest, RequestOptions } from '../http.js';
import { request } from '../http.js';
import type { ListResult } from '../types.js';

/** Shared plumbing of the resource classes. */
export abstract class Resource {
  declare protected readonly config: HttpConfig;

  constructor(config: HttpConfig) {
    // Not enumerable: console.log(kemypay) or JSON.stringify never show the API key it holds.
    Object.defineProperty(this, 'config', { value: config, enumerable: false });
  }

  protected async call<T>(req: HttpRequest): Promise<T> {
    return (await request<T>(this.config, req)).data;
  }

  protected async fetchList<T, P>(path: string, query: HttpRequest['query'], options?: RequestOptions): Promise<ListResult<T, P>> {
    const response = await request<T[]>(this.config, { method: 'GET', path, query, options });
    return { data: Array.isArray(response.data) ? response.data : [], pagination: (response.pagination ?? {}) as P };
  }
}

export function invalid(message: string, field?: string): InvalidRequestError {
  return new InvalidRequestError({ code: 'INVALID_ARGUMENT', message, details: field ? { [field]: message } : null });
}

/** Path segment: non-empty string, URL-encoded. */
export function segment(value: unknown, name: string): string {
  if (typeof value !== 'string' || value.trim() === '') throw invalid(`\`${name}\` must be a non-empty string.`, name);
  return encodeURIComponent(value);
}

export function requireObject(params: unknown, name: string): Record<string, unknown> {
  if (!params || typeof params !== 'object' || Array.isArray(params)) throw invalid(`\`${name}\` must be an object.`);
  return params as Record<string, unknown>;
}

/** Amounts are decimal strings: refuse numbers early, with a message that says why. */
export function requireAmount(params: Record<string, unknown>, field = 'amount', required = true): void {
  const value = params[field];
  if (value === undefined && !required) return;
  if (typeof value === 'number') {
    throw invalid(
      `\`${field}\` must be a string such as "49.00", not a number: floating-point numbers cannot hold exact amounts.`,
      field,
    );
  }
  if (typeof value !== 'string' || !/^\d+(\.\d+)?$/.test(value)) {
    throw invalid(`\`${field}\` must be a positive decimal string such as "49.00".`, field);
  }
}

export function requireString(params: Record<string, unknown>, field: string): void {
  const value = params[field];
  if (typeof value !== 'string' || value.trim() === '') throw invalid(`\`${field}\` is required (a non-empty string).`, field);
}
