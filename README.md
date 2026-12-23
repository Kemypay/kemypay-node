# @kemypay/node

**Get paid in crypto by customers anywhere in the world, and by mobile money where that is how they pay, from a few
lines of server code.** The official KemyPay server SDK for Node.js and TypeScript.

[![npm](https://img.shields.io/npm/v/@kemypay/node.svg)](https://www.npmjs.com/package/@kemypay/node)
[![license](https://img.shields.io/npm/l/@kemypay/node.svg)](LICENSE)

## What you can collect

[KemyPay](https://kemypay.com) is a payment gateway. Your server creates a payment, your customer pays it:

- **Crypto, worldwide**: stablecoins (USDT, USDC) and major coins on the networks your customers already use (Tron,
  Ethereum, Base, Solana, Polygon, BNB Chain, Arbitrum, Optimism, TON…). Exact amount, deposit address, QR code,
  hosted page, signed webhooks.
- **Mobile money**, in the [countries](https://docs.kemypay.com/supported-countries/mobile-money) where people pay
  from their phone: the customer approves with their PIN, you get a webhook.

You price in your own currency (USD, EUR or a local one), you choose the methods in your code (both by default), your
customers pay in their language (38 languages on the hosted page), and your secret key never leaves your server.

- **Zero dependencies.** Native `fetch`, Node.js 18+.
- **Typed.** Full TypeScript definitions for every request, response, error and webhook event. ESM and CommonJS.
- **Safe by default.** Amounts are strings (never floats), retries never charge twice, the key never shows up in logs
  or errors, publishable keys are refused.
- **Webhooks verified in one line**: HMAC-SHA256, constant-time comparison, 5-minute replay window.

---

## Contents

- [Install](#install)
- [Quick start](#quick-start)
- [The checkout example, with screenshots](#the-checkout-example)
- [Step by step in your own app](#step-by-step-in-your-own-app)
- [Payment sessions](#payment-sessions) · [Crypto payments](#crypto-payments) · [Mobile money](#mobile-money)
- [Webhooks](#webhooks)
- [Errors](#errors)
- [Retries, timeouts and options](#retries-timeouts-and-options)
- [Test mode](#test-mode)
- [Going live](#going-live)
- [Security](#security) · [TypeScript](#typescript)
- [Links and support](#links-and-support)

---

## Install

```bash
npm install @kemypay/node
```

```ts
import KemyPay from '@kemypay/node';                 // ES modules / TypeScript
const { KemyPay } = require('@kemypay/node');        // CommonJS
```

Requires Node.js 18 or later (or any runtime with `fetch` and `node:crypto`). Server side only: in the browser, use
[kemypay.js](https://github.com/Kemypay/kemypay-js) with a publishable key.

## Quick start

```ts
import KemyPay from '@kemypay/node';

const kemypay = new KemyPay(process.env.KEMYPAY_SECRET_KEY!);   // sk_test_… while you build

const session = await kemypay.paymentSessions.create({
  amount: '49.00',          // a string, from YOUR database, never from the browser
  currency: 'USD',          // or 'EUR', or a local currency
  reference: 'order-1042',  // your order id: makes the call idempotent, never charged twice
  return_url: 'https://shop.example.com/orders/1042/thanks',
});

redirect(session.url);      // hosted page: crypto + mobile money, 38 languages
```

That is all it takes to get paid. Then fulfil the order from the [webhook](#webhooks), not from the redirect. Prefer
your own payment page? Send `session.client_secret` to the browser and let
[kemypay.js](https://github.com/Kemypay/kemypay-js) take it from there.

<p align="center"><img src="docs/screenshots/hosted-page-choice.png" alt="KemyPay hosted page: choose crypto or mobile money" width="720"></p>
<p align="center"><sub><code>session.url</code>: the hosted page of the session. The customer chooses crypto or mobile money, in their language.</sub></p>

---

## The checkout example

[`examples/checkout`](examples/checkout) is a complete shop checkout in about 250 lines, with no framework. It runs on
your machine in 5 minutes, in test mode (no real money):

- **the server** (`server.js`) creates the payment session with **@kemypay/node** and your **secret** key, and
  verifies the webhooks;
- **the page** (`public/`) lets the customer pay with **kemypay.js** and your **publishable** key: crypto first, then
  mobile money, or the KemyPay hosted page.

```bash
git clone https://github.com/Kemypay/kemypay-node.git
cd kemypay-node/examples/checkout
npm install
cp .env.example .env   # sk_test_…, pk_test_…, whsec_… from Developers → API keys / Webhooks
npm start              # http://localhost:3000
```

<table>
  <tr>
    <td width="62%" valign="top"><img src="docs/screenshots/example-checkout-desktop.png" alt="Desktop: crypto payment with QR code, exact amount and address" width="100%"></td>
    <td width="38%" valign="top"><img src="docs/screenshots/example-checkout-mobile.png" alt="Mobile: mobile money with country, operator and phone number" width="100%"></td>
  </tr>
  <tr>
    <td align="center"><sub><b>Crypto, desktop (1440 px).</b> The server set the price (49.00 USD). The customer picks a network and a crypto, and gets the exact amount (network fee included), the address and a QR code.</sub></td>
    <td align="center"><sub><b>Mobile money, phone (390 px).</b> Country, operator, phone number: the customer approves on their phone.</sub></td>
  </tr>
</table>

"Pay on the KemyPay hosted page" sends the customer to `session.url` instead. Crypto first:

<p align="center"><img src="docs/screenshots/hosted-page-crypto.png" alt="Hosted page, crypto: exact amount, address, QR code and countdown" width="720"></p>
<p align="center"><sub>Hosted page, crypto: exact amount to send, address, QR code, countdown, confirmed live on the page.</sub></p>

Then mobile money, here for a session priced in a local currency:

<p align="center"><img src="docs/screenshots/hosted-page-mobile-money.png" alt="Hosted page, mobile money: the customer picks their country" width="720"></p>
<p align="center"><sub>Hosted page, mobile money: country, operator, phone number, then approval with the PIN.</sub></p>

Once paid, the example shows **paid** only when **its server** has confirmed it (webhook, or
`paymentSessions.retrieve()` as a safety net), never on the browser's word. Full walkthrough, test numbers and the
code tour: [examples/checkout/README.md](examples/checkout/README.md).

---

## Step by step in your own app

Three steps: create a session on your server, let the customer pay, fulfil the order from the webhook.

### 1. Create a payment session (server)

```ts
import KemyPay from '@kemypay/node';

const kemypay = new KemyPay(process.env.KEMYPAY_SECRET_KEY!); // sk_test_… or sk_live_…

app.post('/checkout', async (req, res) => {
  const order = await db.orders.create({ product: 'pro-yearly', total: '49.00', currency: 'USD' });

  const session = await kemypay.paymentSessions.create({
    amount: order.total,              // "49.00": from YOUR database, never from the browser
    currency: order.currency,
    reference: `order-${order.id}`,   // same reference + same body = same session, never charged twice
    description: 'Acme Pro, 1 year',
    return_url: `https://shop.example.com/orders/${order.id}/thanks`,
    cancel_url: 'https://shop.example.com/cart',
    metadata: { order_id: String(order.id) },
  });

  res.json({ clientSecret: session.client_secret, url: session.url });
});
```

The session can be paid for 15 minutes (`expires_at`). It offers **crypto and mobile money** unless you send
`methods: ['crypto']` or `methods: ['mobile_money']`.

### 2. Let the customer pay (browser)

Either redirect to `session.url` (the hosted page, nothing to build), or use kemypay.js in your own page:

```html
<script src="https://unpkg.com/kemypay@0.1.1/dist/kemypay.min.js"></script>
<script>
  const kemypay = KemyPay('pk_test_…');                       // publishable key only
  payButton.onclick = () => kemypay.redirectToCheckout({ clientSecret }); // or payWithCrypto / payWithMobileMoney
</script>
```

### 3. Fulfil the order from the webhook (server)

```ts
import express from 'express';
import { WebhookSignatureError } from '@kemypay/node';

// The RAW body is required to check the signature: use express.raw on this route.
app.post('/webhooks/kemypay', express.raw({ type: 'application/json' }), (req, res) => {
  let event;
  try {
    event = kemypay.webhooks.constructEvent(req.body, req.headers['x-kemypay-signature'], process.env.KEMYPAY_WEBHOOK_SECRET!);
  } catch (error) {
    if (error instanceof WebhookSignatureError) return res.status(400).send('Invalid signature');
    throw error;
  }

  if (event.type === 'payment_session.completed') {
    fulfilOnce(event.id, event.data.reference);   // store event.id: an event can be delivered twice
  }
  res.sendStatus(200);                            // answer 2xx fast, do slow work in the background
});
```

Never ship on the browser's word alone. As a safety net next to the webhook, read the session from your server:
`await kemypay.paymentSessions.retrieve(sessionId)`.

---

## Payment sessions

The simplest way to get paid: one amount, every method you allow, a hosted page and a `client_secret` for
[kemypay.js](https://github.com/Kemypay/kemypay-js).

```ts
const session = await kemypay.paymentSessions.create({
  amount: '49.00',
  currency: 'USD',                       // or 'EUR', or a local currency
  reference: 'order-1042',
  methods: ['crypto', 'mobile_money'],   // optional: both by default
  customer_email: 'customer@example.com',
});

await kemypay.paymentSessions.retrieve(session.id);   // status: open | completed | expired | cancelled
await kemypay.paymentSessions.cancel(session.id);     // only while open
const { data, pagination } = await kemypay.paymentSessions.list({ status: 'completed', limit: 50 });
```

Once paid, `session.payment` tells you how:

```ts
if (session.status === 'completed' && session.payment?.method === 'crypto') {
  // "paid" / "paid_over": the full amount arrived. "wrong_amount" (too little) and "paid_late" also complete the
  // session: the money is on your balance, you decide.
  console.log(session.payment.crypto_status);
}
```

| Method | Route |
|---|---|
| `paymentSessions.create(params)` | `POST /payment-sessions` |
| `paymentSessions.retrieve(id)` | `GET /payment-sessions/{id}` |
| `paymentSessions.cancel(id)` | `POST /payment-sessions/{id}/cancel` |
| `paymentSessions.list({ status, page, limit })` | `GET /payment-sessions` |

## Crypto payments

Want full control over the crypto flow (your own payment screen, a fixed crypto amount)? Create a crypto payment
directly: you get a deposit address, the exact amount to send and a hosted page.

```ts
// Which currency + network pairs can my key use right now?
const assets = await kemypay.cryptoAssets.list();
// [{ currency: 'USDT', network: 'TRON', name: 'Tether USD (TRC-20)', decimals: 6, available: true, testnet: 'TRON_NILE' }, …]

const payment = await kemypay.cryptoPayments.create({
  amount: '25.00',                 // in the crypto, as a string
  currency: 'USDT',
  network: 'TRON',
  order_id: 'order-2026-12-20-0001', // idempotent, used forever
  expires_in_minutes: 30,          // optional, 5 to 1440
  underpaid_tolerance_percent: '0.5', // optional, "0" to "5"
});

payment.address;        // where the customer sends the money
payment.amount_to_pay;  // "26.000000" = amount + network fee (paid by the customer)
payment.memo;           // TON only: the customer MUST put it in the transfer comment. Always show it.
payment.checkout_url;   // ready-made hosted page
```

```ts
const detail = await kemypay.cryptoPayments.retrieve(payment.id); // + on-chain transfers and status history
await kemypay.cryptoPayments.cancel(payment.id);                  // only while nothing was received

// Cursor pagination, one page…
const page = await kemypay.cryptoPayments.list({ status: 'paid', limit: 100 });
// …or every payment, page after page
for await (const p of kemypay.cryptoPayments.listAll({ status: 'paid' })) {
  console.log(p.order_id, p.amount_received, p.currency);
}
```

Statuses: `created` → `seen` (on the chain, not final) → `paid` / `paid_over`, or `wrong_amount_waiting`,
`wrong_amount`, `paid_late`, `expired`, `cancelled`, `under_review`. Deliver on `paid` and `paid_over`. Details:
[crypto statuses](https://docs.kemypay.com/guides/crypto/statuses).

| Method | Route |
|---|---|
| `cryptoAssets.list()` | `GET /crypto/assets` |
| `cryptoPayments.create(params)` | `POST /crypto/payments` |
| `cryptoPayments.retrieve(id)` | `GET /crypto/payments/{id}` |
| `cryptoPayments.cancel(id)` | `POST /crypto/payments/{id}/cancel` |
| `cryptoPayments.list({ status, cursor, limit })` / `listAll()` | `GET /crypto/payments` |

## Mobile money

Two server-side tools, on top of payment sessions:

**Collections**: you already have the customer's number; they get a prompt on their phone and approve with their PIN.

```ts
const collection = await kemypay.mobileMoneyCollections.create({
  service: process.env.KEMYPAY_SERVICE_CODE!, // the mobile money service that collects
  amount: '1500',                             // in the operator's currency, as a string
  currency: 'KES',
  phone_number: '254712345789',               // with the country code
  reference: 'order-1043',                    // required: the customer is never charged twice
  description: 'Acme Pro',
});
// status: processing (or pending). The result arrives by webhook: mobile_money.collection.completed / .failed

await kemypay.mobileMoneyCollections.retrieve(collection.code);
await kemypay.mobileMoneyCollections.list({ status: 'completed' });
```

**Payment links**: a hosted page for a fixed amount, to share by message or email. Paid once, valid 24 hours.

```ts
const link = await kemypay.mobileMoneyPaymentLinks.create({
  service: process.env.KEMYPAY_SERVICE_CODE!,
  amount: '1500',
  currency: 'KES',
  description: 'Invoice 1042',
  reference: 'INV-1042',
  notify_customer: true,
  customer_email: 'customer@example.com',
});
console.log(link.url);   // share it

await kemypay.mobileMoneyPaymentLinks.retrieve(link.code);  // status: active | paid | expired | disabled
await kemypay.mobileMoneyPaymentLinks.disable(link.code);   // close it at once
```

Countries, operators, limits and decimals: [supported countries](https://docs.kemypay.com/supported-countries/mobile-money).

| Method | Route |
|---|---|
| `mobileMoneyCollections.create(params)` | `POST /mobile-money/collections` |
| `mobileMoneyCollections.retrieve(code)` | `GET /mobile-money/collections/{code}` |
| `mobileMoneyCollections.list({ service, status, page, limit })` | `GET /mobile-money/collections` |
| `mobileMoneyPaymentLinks.create(params)` | `POST /mobile-money/payment-links` |
| `mobileMoneyPaymentLinks.retrieve(code)` | `GET /mobile-money/payment-links/{code}` |
| `mobileMoneyPaymentLinks.disable(code)` | `POST /mobile-money/payment-links/{code}/disable` |
| `mobileMoneyPaymentLinks.list({ service, status, page, limit })` | `GET /mobile-money/payment-links` |

## Webhooks

Every delivery carries `X-KemyPay-Signature: t=<unix timestamp>,v1=<hex>`, where
`v1 = HMAC_SHA256(key = your signing secret, message = "<t>.<raw body>")`.

```ts
const event = kemypay.webhooks.constructEvent(rawBody, signatureHeader, secret);   // 5-minute window
// kemypay.webhooks.constructEvent(rawBody, signatureHeader, secret, 600)           // custom tolerance, in seconds
// KemyPay.webhooks.constructEvent(…) works too, without creating a client
```

`constructEvent` checks the timestamp, compares the signature in constant time (several `v1` values are accepted)
and returns the parsed, typed event. Otherwise it throws a `WebhookSignatureError`: answer `400` and do nothing else.

| `error.code` | Meaning |
|---|---|
| `WEBHOOK_SIGNATURE_MISSING` | No `X-KemyPay-Signature` header, or malformed |
| `WEBHOOK_SIGNATURE_INVALID` | Wrong secret (test and live endpoints have different secrets), or the body was changed / re-encoded |
| `WEBHOOK_TIMESTAMP_OUTSIDE_TOLERANCE` | Older than 5 minutes (replayed) or your server clock is wrong |
| `WEBHOOK_SECRET_MISSING` | Empty secret |
| `WEBHOOK_PAYLOAD_INVALID` | You passed a parsed object instead of the raw body, or the body is not an event |

**Always pass the raw body** (Buffer or string), exactly as received:

| Framework | Raw body |
|---|---|
| Express | `express.raw({ type: 'application/json' })` on the webhook route → `req.body` |
| Fastify | `addContentTypeParser('application/json', { parseAs: 'buffer' }, …)` → `req.body` |
| Next.js (App Router) | `await request.text()` |
| node:http | collect the chunks → `Buffer.concat(chunks)` |

Narrow the event with `event.type`, the `data` is typed for you:

```ts
switch (event.type) {
  case 'payment_session.completed':  event.data.reference; event.data.payment; break;      // PaymentSession
  case 'crypto.payment.paid':
  case 'crypto.payment.paid_over':   event.data.order_id; event.data.object_version; break; // crypto payment
  case 'mobile_money.collection.completed': event.data.net_amount; break;                  // Collection
  default: break;  // other events: answer 200 and ignore
}
```

Process each event **once** (store `event.id`), check `event.mode` (`test` or `live`) before delivering, and answer
`2xx` quickly. For crypto events, also keep the highest `data.object_version` per payment and ignore older ones.

Test your handler without KemyPay:

```ts
const payload = JSON.stringify({ id: 'evt_test_1', type: 'payment_session.completed', created_at: new Date().toISOString(), data: session, mode: 'test' });
const header = kemypay.webhooks.generateTestHeaderString({ payload, secret: 'whsec_test_…' });
```

Or from the terminal with [@kemypay/cli](https://github.com/Kemypay/kemypay-cli): it signs a sample event with your
secret and posts it to your local handler, with no call to KemyPay.

```bash
npx @kemypay/cli trigger crypto.payment.paid --local --forward-to http://localhost:3000/webhooks/kemypay
npx @kemypay/cli trigger payment_session.completed --local --forward-to http://localhost:3000/webhooks/kemypay
```

## Errors

Every error is a `KemyPayError` (or a subclass), with:

| Property | Content |
|---|---|
| `code` | Stable code: match on it (`VALIDATION_ERROR`, `IDEMPOTENCY_CONFLICT`…) |
| `message` | Human-readable, in English |
| `status` | HTTP status, `0` when no answer was received |
| `details` | Extra data from the API: invalid fields, `retry_after`, `status`… |
| `requestId` | Quote it to support: we find the call in seconds |
| `fieldErrors` | For `VALIDATION_ERROR`: field → message |
| `retryAfter` | For `RATE_LIMIT_EXCEEDED`: seconds to wait |

```ts
import { KemyPayError, InvalidRequestError, ConflictError } from '@kemypay/node';

try {
  await kemypay.paymentSessions.create({ amount: '49.00', currency: 'USD', reference: 'order-1042' });
} catch (error) {
  if (error instanceof InvalidRequestError) console.log(error.fieldErrors);     // { amount: 'Too many decimals…' }
  else if (error instanceof ConflictError && error.code === 'IDEMPOTENCY_CONFLICT') {
    // this reference was already used with another body: details.payment_session = the first session
  } else if (error instanceof KemyPayError) {
    console.error(error.code, error.status, error.requestId, error.message);
  } else throw error;
}
```

| Class | When | Typical codes |
|---|---|---|
| `AuthenticationError` | 401, or a bad key given to the SDK | `AUTHENTICATION_FAILED`, `PUBLISHABLE_KEY_NOT_ALLOWED`, `INVALID_API_KEY` |
| `PermissionError` | 403 | `IP_NOT_ALLOWED`, `BUSINESS_ACCOUNT_REQUIRED`, `BUSINESS_NOT_VERIFIED`, `CRYPTO_NOT_ENABLED`, `FORBIDDEN` |
| `NotFoundError` | 404 | `RESOURCE_NOT_FOUND`: check the id and the mode of the key |
| `ConflictError` | 409 | `IDEMPOTENCY_CONFLICT`, `PAYMENT_SESSION_CLOSED` |
| `InvalidRequestError` | 400 / 422, or refused by the SDK before the call | `VALIDATION_ERROR`, `COUNTRY_NOT_SUPPORTED`, `INVALID_ARGUMENT` |
| `RateLimitError` | 429 | `RATE_LIMIT_EXCEEDED` |
| `ApiError` | 5xx, or an unexpected answer | `INTERNAL_ERROR`, `OPERATION_FAILED`, `PRICE_UNAVAILABLE`, `API_ERROR` |
| `ConnectionError` | No answer | `NETWORK_ERROR`, `TIMEOUT`, `ABORTED` |
| `WebhookSignatureError` | `constructEvent` refused a delivery | `WEBHOOK_*` |

The SDK checks obvious mistakes before calling the API (status `0`, code `INVALID_ARGUMENT`), for example an amount
given as a number: `49.9` cannot be represented exactly in floating point, so `amount` must be the string `"49.90"`.

Full list of API codes: [Errors](https://docs.kemypay.com/guides/errors).

## Retries, timeouts and options

```ts
const kemypay = new KemyPay(process.env.KEMYPAY_SECRET_KEY!, {
  timeout: 30_000,   // ms per attempt (default 30 s)
  maxRetries: 2,     // default 2
  fetch: myFetch,    // optional: your own fetch (proxy, logging, tests)
});

// Per call
await kemypay.paymentSessions.retrieve(id, { timeout: 5_000, maxRetries: 0, signal: controller.signal, requestId: 'order-1042-check' });
```

The SDK retries, with growing waits (0.5 s, 1 s, 2 s… with jitter, or `Retry-After` when the API gives one), after a
network error, a timeout, a `5xx` or a `429`:

| Call | Retried? |
|---|---|
| `GET` (retrieve, list) | Yes |
| `POST` that carries a `reference` / `order_id` (sessions with a reference, crypto payments, collections) | Yes: KemyPay returns the same payment, never charged twice |
| Other `POST` (cancel, disable, payment link, session without reference) | Only on `429` (nothing was done) |
| Any `4xx` other than `429` | Never |

Every call sends `User-Agent: KemyPay-SDK/node/<version>`, `X-KemyPay-Client: kemypay-node/<version>` and an
`X-Request-ID` (yours, or a random one), so every error carries a request id, even without an answer.

## Test mode

Use your `sk_test_…` key: same API, no real money, test and live data are separate (`kemypay.mode` tells you which).

- **Crypto**: test payments run on public test networks (Tron Nile, Base Sepolia, Solana Devnet…) with free test
  coins. `cryptoAssets.list()` gives the test network of each pair (`testnet`).
- **Mobile money**: simulated. The **last 3 digits** of the phone number decide the result: `789` paid, `129` paid
  after about 60 s, `049` insufficient balance, `039` not approved, `029` payer not found, `019` limit reached,
  `069` unknown error.

Details: [Test mode](https://docs.kemypay.com/test-mode).

## Going live

Going live changes **keys and settings, not code**. Before your first real payment:

1. **Your business is verified** by our team. Until then, a live key gets `403 BUSINESS_NOT_VERIFIED`.
2. **Live crypto is open for your account**: write to [hi@kemypay.com](mailto:hi@kemypay.com) from the email of your
   account (`403 CRYPTO_NOT_ENABLED` until then). Meanwhile you can go live with `methods: ['mobile_money']`.
3. **Your mobile money service is active** (after our review). With several services, send `service`.
4. **Live keys**: `sk_live_…` in your server environment only (secret manager, never in Git), the **IP addresses of
   your servers** in the allowlist of the key, `pk_live_…` in your front end.
5. **Your domains are allowed** for the live publishable key (`https://shop.example.com`, each subdomain separately).
6. **A live webhook endpoint** with the `payment_session.*` events, and its **live** `whsec_…` in your server
   environment.
7. **`return_url` and `cancel_url` are `https://`** (`http://localhost` is test only).

Full checklist and code review: [Go live](https://docs.kemypay.com/guides/checkout/go-live).

## Security

- **Secret keys stay on your server.** The SDK refuses a publishable key (`pk_…`) and warns loudly if it ever runs in
  a browser. In the page, use kemypay.js with a publishable key.
- **The key never leaks through the SDK**: it is not in error messages, `error.toJSON()`, `console.log(kemypay)` or
  `JSON.stringify(kemypay)`.
- **Amounts come from your database**, never from the browser, and are strings.
- **Webhooks**: always `constructEvent` on the raw body; process each `event.id` once; never deliver on a `test` event
  in production.
- API calls must come from one of the **allowed IP addresses** of your account (`IP_NOT_ALLOWED` otherwise): add
  the IP of your server in your dashboard.

## TypeScript

Every type is exported: `PaymentSession`, `CreatePaymentSessionParams`, `CryptoPayment`, `CryptoPaymentDetail`,
`CryptoAsset`, `Collection`, `PaymentLink`, `KemyPayEvent`, `PaymentSessionEvent`, `CryptoPaymentEvent`,
`CollectionEvent`, `KemyPayErrorCode`…

```ts
import type { PaymentSession, KemyPayEvent } from '@kemypay/node';
```

Works with `module: "NodeNext"` (ESM and CommonJS) and `moduleResolution: "Bundler"`.

## Links and support

- Documentation: [docs.kemypay.com](https://docs.kemypay.com) · API reference: `https://api.kemypay.com/v1`
- Browser library: [kemypay.js](https://github.com/Kemypay/kemypay-js) (`npm install kemypay`)
- Command line: [@kemypay/cli](https://github.com/Kemypay/kemypay-cli): forward webhooks to localhost, trigger test
  events
- Postman collection: [kemypay-postman](https://github.com/Kemypay/kemypay-postman)
- Email: [hi@kemypay.com](mailto:hi@kemypay.com) (with the `requestId` of the failing call)
- Bugs and ideas: [GitHub issues](https://github.com/Kemypay/kemypay-node/issues)

MIT License, © Kemite Group, LLC.
