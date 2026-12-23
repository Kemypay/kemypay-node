import { inspect } from 'node:util';
import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import KemyPayDefault, { AuthenticationError, KemyPay, KemyPayError, VERSION, webhooks } from '../src';
import { TEST_KEY } from './helpers';

describe('KemyPay client', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('is the default export too', () => {
    expect(KemyPayDefault).toBe(KemyPay);
  });

  it('accepts test and live secret keys and exposes the mode', () => {
    expect(new KemyPay(TEST_KEY).mode).toBe('test');
    expect(new KemyPay('sk_live_FAKEKEY0000000000').mode).toBe('live');
  });

  it('refuses a publishable key with a clear message', () => {
    try {
      new KemyPay('pk_test_abcdef123456');
      expect.fail('should throw');
    } catch (error) {
      expect(error).toBeInstanceOf(AuthenticationError);
      expect((error as KemyPayError).code).toBe('PUBLISHABLE_KEY_NOT_ALLOWED');
      expect((error as Error).message).toMatch(/SECRET key \(sk_/);
      expect((error as Error).message).toMatch(/kemypay\.js/);
      expect((error as Error).message).not.toContain('pk_test_abcdef123456');
    }
  });

  it('refuses a missing or malformed key without echoing it', () => {
    expect(() => new KemyPay('')).toThrowError(/No API key/);
    expect(() => new KemyPay(undefined as unknown as string)).toThrowError(KemyPayError);
    try {
      new KemyPay('whsec_not_a_key');
    } catch (error) {
      expect((error as KemyPayError).code).toBe('INVALID_API_KEY');
      expect((error as Error).message).not.toContain('whsec_not_a_key');
    }
  });

  it('validates timeout and maxRetries', () => {
    expect(() => new KemyPay(TEST_KEY, { timeout: 0 })).toThrowError(/timeout/);
    expect(() => new KemyPay(TEST_KEY, { maxRetries: -1 })).toThrowError(/maxRetries/);
    expect(() => new KemyPay(TEST_KEY, { maxRetries: 1.5 })).toThrowError(/maxRetries/);
  });

  it('never shows the secret key in console.log, util.inspect or JSON', () => {
    const kemypay = new KemyPay(TEST_KEY);
    expect(inspect(kemypay, { depth: 10 })).not.toContain(TEST_KEY);
    expect(JSON.stringify(kemypay)).not.toContain(TEST_KEY);
    expect(inspect(kemypay.paymentSessions, { depth: 10 })).not.toContain(TEST_KEY);
  });

  it('warns once when it runs in a browser', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const g = globalThis as Record<string, unknown>;
    g['window'] = {};
    g['document'] = {};
    try {
      new KemyPay(TEST_KEY);
      new KemyPay(TEST_KEY);
    } finally {
      delete g['window'];
      delete g['document'];
    }
    expect(warn).toHaveBeenCalledTimes(1);
    expect(String(warn.mock.calls[0]?.[0])).toMatch(/SECRET key in a browser/);
    expect(String(warn.mock.calls[0]?.[0])).not.toContain(TEST_KEY);
  });

  it('does not warn on a server', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    new KemyPay(TEST_KEY);
    expect(warn).not.toHaveBeenCalled();
  });

  it('exposes every resource and the webhooks helper', () => {
    const kemypay = new KemyPay(TEST_KEY);
    expect(typeof kemypay.paymentSessions.create).toBe('function');
    expect(typeof kemypay.cryptoAssets.list).toBe('function');
    expect(typeof kemypay.cryptoPayments.create).toBe('function');
    expect(typeof kemypay.mobileMoneyCollections.create).toBe('function');
    expect(typeof kemypay.mobileMoneyPaymentLinks.disable).toBe('function');
    expect(kemypay.webhooks).toBe(webhooks);
    expect(KemyPay.webhooks).toBe(webhooks);
  });

  it('keeps VERSION in sync with package.json', () => {
    const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')) as { version: string };
    expect(VERSION).toBe(pkg.version);
    expect(KemyPay.VERSION).toBe(pkg.version);
  });

  it('has zero runtime dependencies', () => {
    const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')) as Record<string, unknown>;
    expect(pkg['dependencies']).toBeUndefined();
    expect(pkg['peerDependencies']).toBeUndefined();
  });
});
