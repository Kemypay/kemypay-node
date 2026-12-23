// KemyPay checkout example: @kemypay/node on the server, kemypay.js in the page. Node.js only, no framework.
//
//   GET  /                   the payment page (public/), which uses kemypay.js with your PUBLISHABLE key
//   GET  /api/config         what the page needs: publishable key, product, prices
//   POST /api/checkout       creates a payment session with your SECRET key (@kemypay/node)
//                            optional JSON body: { "currency": "USD" | "EUR", "methods": ["crypto"] | ["mobile_money"] }
//   GET  /api/orders/:ref    order status, confirmed by the webhook and by the API (never by the browser)
//   POST /webhooks/kemypay   receives and verifies KemyPay webhooks (kemypay.webhooks.constructEvent)
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import KemyPay, { KemyPayError, WebhookSignatureError } from '@kemypay/node';

const PORT = Number(process.env.PORT || 3000);
const BASE_URL = process.env.BASE_URL || `http://localhost:${PORT}`;
const SECRET_KEY = process.env.KEMYPAY_SECRET_KEY || '';
const PUBLISHABLE_KEY = process.env.KEMYPAY_PUBLISHABLE_KEY || '';
const WEBHOOK_SECRET = process.env.KEMYPAY_WEBHOOK_SECRET || '';
// Leave it out: https://api.kemypay.com/v1. Only set it to point the example at a local mock.
const API_BASE = process.env.KEMYPAY_API_BASE || undefined;

if (!SECRET_KEY.startsWith('sk_test_')) {
  console.error('Set KEMYPAY_SECRET_KEY to your TEST secret key (sk_test_…) in .env. This example never uses live keys.');
  process.exit(1);
}
if (!PUBLISHABLE_KEY.startsWith('pk_test_')) {
  console.error('Set KEMYPAY_PUBLISHABLE_KEY to your TEST publishable key (pk_test_…) in .env.');
  process.exit(1);
}
if (!WEBHOOK_SECRET) {
  console.warn('KEMYPAY_WEBHOOK_SECRET is not set: webhooks will be refused until you add it.');
}

// One client for the whole app. It retries safely (GET, and POST with a reference) and never logs the key.
const kemypay = new KemyPay(SECRET_KEY, { baseUrl: API_BASE });

// What this demo shop sells. THE PRICE IS SET HERE, ON THE SERVER: the browser only picks the currency.
// Amounts are always strings, in the unit of the currency.
const PRODUCT = { name: 'Acme Pro, 1 year', currency: 'USD' };
const PRICES = { USD: '49.00', EUR: '45.00' };

// In-memory "database": reference -> order. Use your real database in production.
const orders = new Map();
// Event ids already processed: a webhook can be delivered more than once.
const processedEvents = new Set();

function badRequest(message) {
  return Object.assign(new Error(message), { status: 400 });
}

/** Reads the shopper's choices (currency, methods) and refuses anything else. Never reads an amount. */
function checkoutOptions(input) {
  const currency = input?.currency ?? PRODUCT.currency;
  if (!Object.hasOwn(PRICES, currency)) throw badRequest(`Unknown currency. Use one of: ${Object.keys(PRICES).join(', ')}.`);
  const methods = input?.methods ?? undefined;
  if (methods !== undefined) {
    const valid = Array.isArray(methods) && methods.length === 1 && ['crypto', 'mobile_money'].includes(methods[0]);
    if (!valid) throw badRequest('`methods` must be ["crypto"] or ["mobile_money"], or be left out (both).');
  }
  return { currency, amount: PRICES[currency], methods };
}

async function createCheckout(input) {
  const { currency, amount, methods } = checkoutOptions(input);
  const reference = `order-${Date.now()}`;
  // The reference makes the call idempotent: if the network drops, @kemypay/node sends it again safely
  // and KemyPay returns the same session.
  const session = await kemypay.paymentSessions.create({
    amount,
    currency,
    reference,
    description: PRODUCT.name,
    ...(methods ? { methods } : {}), // no `methods` = crypto AND mobile money (the default)
    return_url: `${BASE_URL}/thanks.html?order=${encodeURIComponent(reference)}`,
    cancel_url: `${BASE_URL}/`,
    metadata: { product: PRODUCT.name },
  });
  orders.set(reference, { reference, sessionId: session.id, status: 'pending', paidAt: null });
  // Only the client_secret and the hosted page url go to the browser. Never the secret key.
  return { order: reference, client_secret: session.client_secret, url: session.url, expires_at: session.expires_at };
}

async function orderStatus(reference) {
  const order = orders.get(reference);
  if (!order) return null;
  if (order.status === 'pending') {
    // The webhook is the main signal; reading the session with the secret key is the safety net.
    const session = await kemypay.paymentSessions.retrieve(order.sessionId);
    if (session.status === 'completed') fulfil(order, 'api');
    else if (session.status === 'expired' || session.status === 'cancelled') order.status = session.status;
  }
  return { order: order.reference, status: order.status, paid_at: order.paidAt };
}

function fulfil(order, source) {
  if (order.status === 'paid') return; // already done: never ship twice
  order.status = 'paid';
  order.paidAt = new Date().toISOString();
  console.log(`Order ${order.reference} paid (confirmed by ${source}). Ship it!`);
}

/** Verifies the delivery (signature + 5-minute window), then handles each event once. */
function handleWebhook(rawBody, signatureHeader) {
  const event = kemypay.webhooks.constructEvent(rawBody, signatureHeader, WEBHOOK_SECRET);
  if (processedEvents.has(event.id)) return; // duplicate delivery
  processedEvents.add(event.id);
  if (event.mode !== 'test') return; // this example only sells in test mode

  switch (event.type) {
    case 'payment_session.completed': {
      const order = orders.get(event.data.reference);
      const payment = event.data.payment;
      // Crypto: "paid" / "paid_over" = the full amount arrived. "wrong_amount" (too little) and "paid_late" also
      // complete the session (the money is on your balance): decide yourself, here we only flag it.
      if (payment?.method === 'crypto' && !['paid', 'paid_over'].includes(payment.crypto_status)) {
        console.warn(`Order ${event.data.reference}: crypto payment ${payment.crypto_status}. Check the amount before shipping.`);
      }
      if (order) fulfil(order, 'webhook');
      break;
    }
    case 'payment_session.expired':
    case 'payment_session.cancelled': {
      const order = orders.get(event.data.reference);
      if (order && order.status === 'pending') order.status = event.data.status;
      break;
    }
    case 'payment_session.payment_failed':
      // A mobile money attempt failed. The session stays open: the customer can try again.
      break;
    default:
      // Other events (crypto.payment.*, mobile_money.*…): answer 200 and ignore them here.
      break;
  }
}

// ── Tiny HTTP plumbing ──

const HERE = fileURLToPath(new URL('.', import.meta.url));
const PUBLIC_DIR = join(HERE, 'public');
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8' };

function sendJson(res, status, body) {
  res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(body));
}

async function readBody(req) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > 1_000_000) throw badRequest('Body too large');
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

async function serveFile(res, file) {
  try {
    const content = await readFile(file);
    res.writeHead(200, { 'Content-Type': TYPES[extname(file)] || 'application/octet-stream' });
    res.end(content);
  } catch {
    res.writeHead(404).end('Not found');
  }
}

const server = createServer(async (req, res) => {
  const url = new URL(req.url, BASE_URL);
  try {
    if (req.method === 'POST' && url.pathname === '/webhooks/kemypay') {
      const raw = await readBody(req); // the RAW bytes: needed to check the signature
      try {
        handleWebhook(raw, req.headers['x-kemypay-signature']);
      } catch (error) {
        if (error instanceof WebhookSignatureError) {
          console.warn(`Webhook refused (${error.code}): ${error.message}`);
          return sendJson(res, 400, { error: 'Invalid signature' });
        }
        throw error;
      }
      return sendJson(res, 200, { received: true }); // answer 2xx fast, or KemyPay retries
    }
    if (req.method === 'POST' && url.pathname === '/api/checkout') {
      const raw = (await readBody(req)).toString('utf8').trim();
      let input = {};
      try {
        input = raw ? JSON.parse(raw) : {};
      } catch {
        return sendJson(res, 400, { error: 'The body must be JSON.' });
      }
      return sendJson(res, 200, await createCheckout(input));
    }
    if (req.method === 'GET' && url.pathname === '/api/config') {
      // The publishable key is public by design: in live mode it only works from your allowed domains.
      return sendJson(res, 200, { publishableKey: PUBLISHABLE_KEY, product: PRODUCT, prices: PRICES });
    }
    if (req.method === 'GET' && url.pathname.startsWith('/api/orders/')) {
      const status = await orderStatus(decodeURIComponent(url.pathname.slice('/api/orders/'.length)));
      return status ? sendJson(res, 200, status) : sendJson(res, 404, { error: 'Unknown order' });
    }
    if (req.method === 'GET') {
      const path = url.pathname === '/' ? '/index.html' : url.pathname;
      const file = normalize(join(PUBLIC_DIR, path));
      if (!file.startsWith(PUBLIC_DIR)) return res.writeHead(403).end();
      return serveFile(res, file);
    }
    res.writeHead(405).end();
  } catch (error) {
    if (error instanceof KemyPayError) {
      // code + message + request id: everything support needs, and never the secret key.
      console.error(`KemyPay error ${error.code} (HTTP ${error.status}, request ${error.requestId}): ${error.message}`);
      return sendJson(res, error.status >= 400 && error.status < 500 ? 400 : 502, { error: error.message, code: error.code });
    }
    if (error.status === 400) return sendJson(res, 400, { error: error.message });
    console.error(error);
    sendJson(res, 500, { error: 'Server error' });
  }
});

server.listen(PORT, () => {
  console.log(`KemyPay checkout example (@kemypay/node ${KemyPay.VERSION}) running on ${BASE_URL}, test mode`);
});
