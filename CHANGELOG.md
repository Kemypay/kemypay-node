# Changelog

## 0.1.1 — 2026-12-23

- Docs: README reorganised (what you can collect, short quick start, the checkout example with screenshots, going live, links) with real screenshots of the example on desktop and mobile (`docs/screenshots/example-checkout-*.png`).
- Example: cleaner checkout page style (`examples/checkout/public/style.css`), no change in behaviour.

## 0.1.0 — 2026-12-23
First version of the official KemyPay server SDK for Node.js and TypeScript.

- `paymentSessions`: `create`, `retrieve`, `cancel`, `list`.
- `cryptoAssets.list`; `cryptoPayments`: `create`, `retrieve`, `cancel`, `list`, `listAll` (cursor pagination).
- `mobileMoneyCollections`: `create`, `retrieve`, `list`; `mobileMoneyPaymentLinks`: `create`, `retrieve`, `disable`, `list`.
- `webhooks.constructEvent(payload, signatureHeader, secret, tolerance = 300)`: HMAC-SHA256 `t=…,v1=…`, constant-time
  comparison, replay window of 5 minutes; `generateTestHeaderString` to test your handler.
- Typed errors (`code`, `message`, `details`, `status`, `requestId`), never containing your key.
- Automatic retries with growing waits on network errors, timeouts, 5xx and 429 — for GET calls, and for POST calls
  only when they cannot charge twice (`reference` / `order_id`) or on 429.
- Zero runtime dependencies, ESM + CommonJS, full TypeScript types, Node.js 18+.
