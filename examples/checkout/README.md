# Checkout example: @kemypay/node + kemypay.js

A complete shop checkout in about 250 lines, with no framework:

- **your server** (`server.js`) creates the payment session with **@kemypay/node** and your **secret** key, and
  verifies the webhooks;
- **your page** (`public/`) lets the customer pay with **kemypay.js** and your **publishable** key: crypto from
  anywhere in the world, or mobile money where people pay from their phone, or the KemyPay hosted page.

It runs in test mode only: no real money moves.

<table>
  <tr>
    <td width="62%" valign="top"><img src="../../docs/screenshots/example-checkout-desktop.png" alt="Desktop: crypto payment with QR code, exact amount and address" width="100%"></td>
    <td width="38%" valign="top"><img src="../../docs/screenshots/example-checkout-mobile.png" alt="Mobile: mobile money with country, operator and phone number" width="100%"></td>
  </tr>
  <tr>
    <td align="center"><sub>Crypto on a desktop: exact amount, address and QR code.</sub></td>
    <td align="center"><sub>Mobile money on a phone.</sub></td>
  </tr>
</table>

```
 Browser (pk_test_…)                     server.js (sk_test_…, @kemypay/node)          KemyPay API
 ───────────────────                     ───────────────────────────────────          ───────────
 click "Pay now"  ── POST /api/checkout ─▶ kemypay.paymentSessions.create() ────────▶  session (15 min)
                  ◀── client_secret ────                                     ◀──────  id, client_secret, url
 kemypay.js: payWithCrypto / payWithMobileMoney / redirectToCheckout ──────────────▶  pays the session
 pollSession → completed → /thanks.html
                                          POST /webhooks/kemypay  ◀── signed ───────  payment_session.completed
                                          kemypay.webhooks.constructEvent() → fulfil the order once
 /thanks.html ── GET /api/orders/:ref ──▶ order status (webhook, or paymentSessions.retrieve as a safety net)
```

## 1. What you need

- Node.js 20.6 or later (for `--env-file`; the SDK itself works from Node.js 18).
- A KemyPay **business** account. Test mode works right away, before any verification.
- Three test values from your KemyPay space:
  - **Developers → API keys**: the secret key `sk_test_…` and the publishable key `pk_test_…`;
  - **Developers → Webhooks**: add an endpoint (see step 3), tick the `payment_session.*` events and copy its
    signing secret `whsec_…`.

## 2. Install and start

```bash
cd examples/checkout
npm install            # links @kemypay/node from this repository
cp .env.example .env   # then paste your three test values
npm start
```

Open http://localhost:3000.

| Variable | Value |
|---|---|
| `KEMYPAY_SECRET_KEY` | `sk_test_…`, server only. The example refuses a live key. |
| `KEMYPAY_PUBLISHABLE_KEY` | `pk_test_…`, sent to the page. `localhost` is always allowed in test mode. |
| `KEMYPAY_WEBHOOK_SECRET` | `whsec_…` of your webhook endpoint. |
| `PORT`, `BASE_URL` | Optional. Default `3000` and `http://localhost:3000`. |

## 3. Receive webhooks on your laptop

KemyPay must reach `POST /webhooks/kemypay` over HTTPS. Expose your local server with any tunnel you already use
(for example `cloudflared tunnel --url http://localhost:3000` or `ngrok http 3000`), then add
`https://<your-tunnel>/webhooks/kemypay` as a webhook endpoint in **Developers → Webhooks**, with the
`payment_session.*` events.

Without a webhook the example still works: the thank-you page asks the server, which reads the session with
`kemypay.paymentSessions.retrieve()` as a safety net.

## 4. Pay

<p align="center"><img src="../../docs/screenshots/hosted-page-choice.png" alt="KemyPay hosted page: choose crypto or mobile money" width="640"></p>
<p align="center"><sub>"Pay on the KemyPay hosted page" opens this page: crypto or mobile money, in the customer's language.</sub></p>

**Crypto (worldwide).** Pick a network and a crypto, click **Show the payment address**: you get the exact amount
(network fee included), the address and a QR code. In test mode, crypto runs on public **test networks** (Tron Nile,
Base Sepolia, Solana Devnet…) with free test coins: send them from a test wallet and watch the status change live.

<p align="center"><img src="../../docs/screenshots/hosted-page-crypto.png" alt="Crypto step: exact amount, address, QR code and countdown" width="640"></p>

**Mobile money.** Choose a country and an operator, enter a phone number. In test mode nothing is sent to an operator:
the **last 3 digits** of the number decide the result.

| Number ends with | Result |
|---|---|
| `789` (and any number not listed) | paid |
| `129` | paid after about 60 seconds (like a real customer typing their PIN) |
| `049` | failed: insufficient balance |
| `039` | failed: payment not approved |

<p align="center"><img src="../../docs/screenshots/hosted-page-mobile-money.png" alt="Mobile money step: choose your country" width="640"></p>
<p align="center"><sub>Mobile money on the hosted page, here with a session priced in a local currency.</sub></p>

Once paid, the page goes to `/thanks.html`, which shows **paid** only when **your server** has confirmed it (webhook
or API), never on the browser's word.

## 5. Read the code

| File | What to look at |
|---|---|
| `server.js` → `createCheckout` | `kemypay.paymentSessions.create()` with an amount **set by the server**, a `reference` (idempotent: the SDK can retry it safely) and optional `methods`. Only `client_secret` and `url` go to the browser. |
| `server.js` → `handleWebhook` | `kemypay.webhooks.constructEvent(rawBody, header, secret)` on the **raw** body, then each event `id` processed once, `mode` checked, crypto status read before shipping. |
| `server.js` → `orderStatus` | `kemypay.paymentSessions.retrieve()` as the safety net next to the webhook. |
| `server.js` → error handler | `KemyPayError`: `code`, `status`, `requestId` for your logs; the secret key never appears. |
| `public/app.js` | kemypay.js: `getCryptoOptions` + `payWithCrypto` (crypto first), `payWithMobileMoney`, `pollSession`, `redirectToCheckout`. |

## 6. Going further

- **Crypto only, or mobile money only**: choose it in the page (the server sends `methods: ['crypto']` or
  `['mobile_money']`). Your code decides; both are on by default.
- **Another currency**: `PRICES` in `server.js` (USD and EUR here). Amounts are always strings.
- **Going live**: live keys, your domain in the allowed domains of the publishable key, a live webhook endpoint, and a
  business verified by our team. Checklist: https://docs.kemypay.com/guides/checkout/go-live

Questions: hi@kemypay.com
