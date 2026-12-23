// Browser side of the example. Uses only the PUBLISHABLE key and the session's client_secret (from our server).
// Crypto first (worldwide), then mobile money, then the hosted page.
(async function () {
  const $ = (id) => document.getElementById(id);
  const status = (text, kind) => {
    $('status').textContent = text;
    $('status').className = kind || '';
  };
  /** "1.000000" -> "1": amounts are decimal strings, never floats. */
  const trimZeros = (v) => (String(v).includes('.') ? String(v).replace(/0+$/, '').replace(/\.$/, '') : String(v));

  const config = await (await fetch('/api/config')).json();
  const kemypay = KemyPay(config.publishableKey);

  for (const currency of Object.keys(config.prices)) $('opt-currency').add(new Option(currency, currency));
  $('opt-currency').value = config.product.currency;
  $('product').textContent = config.product.name;
  const showPrice = () => ($('amount').textContent = `${config.prices[$('opt-currency').value]} ${$('opt-currency').value}`);
  showPrice();

  let checkout = null; // { order, client_secret, url, expires_at }
  let poll = null;

  function reset() {
    poll?.abort();
    checkout = null;
    $('pay').hidden = true;
    $('start').disabled = false;
    $('crypto-payment').hidden = true;
    status('');
  }
  $('opt-currency').addEventListener('change', () => { showPrice(); reset(); });
  $('opt-methods').addEventListener('change', reset);

  async function createCheckout() {
    const methods = $('opt-methods').value;
    const res = await fetch('/api/checkout', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      // Only choices go to the server. The amount is set by the server, never by the browser.
      body: JSON.stringify({ currency: $('opt-currency').value, ...(methods ? { methods: [methods] } : {}) }),
    });
    const body = await res.json();
    if (!res.ok) throw new Error(body.error || 'Could not create the payment session.');
    return body;
  }

  function explain(error) {
    if (!(error instanceof KemyPay.KemyPayError)) return error.message;
    switch (error.code) {
      case 'PAYMENT_SESSION_CLOSED':
        return 'This payment session is closed (paid, expired or cancelled). Click "Pay now" to start again.';
      case 'VALIDATION_ERROR':
        return Object.values(error.fieldErrors).join(' ') || error.message;
      case 'CRYPTO_NOT_ENABLED':
        return 'Crypto payments are not open for this shop yet.';
      case 'RATE_LIMIT_EXCEEDED':
        return `Too many attempts. Try again in ${error.retryAfter ?? 'a few'} seconds.`;
      default:
        return `${error.message} (${error.code}${error.requestId ? `, request ${error.requestId}` : ''})`;
    }
  }

  // Follows the session until it is paid, expired or cancelled (or a mobile money attempt fails).
  async function follow() {
    poll?.abort();
    poll = new AbortController();
    try {
      const final = await kemypay.pollSession(checkout.client_secret, {
        signal: poll.signal,
        onUpdate: (s) => {
          const crypto = s.payment.crypto;
          if (crypto && ['seen', 'accepted'].includes(crypto.status)) status(`Payment seen on ${crypto.network}. Confirming…`, 'pending');
          else if (crypto && crypto.status === 'wrong_amount_waiting') status('Part of the amount arrived. Send the rest to the same address.', 'pending');
          else if (s.payment.method === 'mobile_money' && s.payment.status === 'pending') status('Approve the payment on your phone…', 'pending');
        },
      });
      if (final.status === 'completed' || final.payment.status === 'completed') {
        // The thank-you page asks OUR server, which trusts only the webhook and the API.
        window.location.href = `/thanks.html?order=${encodeURIComponent(checkout.order)}`;
      } else if (final.payment.status === 'failed') {
        status(`Payment failed: ${final.payment.failure_reason || 'please try again.'}`, 'error');
      } else {
        status(`This payment session is ${final.status}. Click "Pay now" to start again.`, 'error');
        $('start').disabled = false;
      }
    } catch (error) {
      if (error.code !== 'ABORTED') status(explain(error), 'error');
    }
  }

  // ── Crypto (worldwide) ──
  async function loadCrypto() {
    const options = await kemypay.getCryptoOptions(checkout.client_secret);
    $('crypto-choice').innerHTML = '';
    for (const network of options.networks) {
      const group = document.createElement('optgroup');
      group.label = network.name;
      for (const c of network.cryptos) {
        group.append(new Option(`${c.currency} on ${network.name} (network fee ${trimZeros(c.network_fee)} ${c.currency})`, `${c.currency}:${network.network}`));
      }
      $('crypto-choice').append(group);
    }
    if (options.payment) { showCrypto(options.payment); follow(); }
  }
  function showCrypto(payment) {
    $('crypto-payment').hidden = false;
    $('crypto-qr').src = payment.qr;
    $('crypto-amount').textContent = `${trimZeros(payment.amount)} ${payment.currency} (${payment.network})`;
    $('crypto-address').textContent = payment.address;
    $('crypto-memo-row').hidden = !payment.memo; // REQUIRED when present (TON): always show it
    $('crypto-memo').textContent = payment.memo || '';
    $('crypto-expires').textContent = new Date(payment.expires_at).toLocaleTimeString();
    $('crypto-wallet').hidden = !payment.pay_uri;
    if (payment.pay_uri) $('crypto-wallet').href = payment.pay_uri;
  }
  $('crypto-form').addEventListener('submit', async (event) => {
    event.preventDefault();
    const [currency, network] = $('crypto-choice').value.split(':');
    try {
      showCrypto(await kemypay.payWithCrypto(checkout.client_secret, { currency, network }));
      status('Send the exact amount. This page updates by itself.', 'pending');
      follow();
    } catch (error) {
      status(explain(error), 'error');
    }
  });

  // ── Mobile money ──
  let countries = [];
  function fillOperators() {
    const country = countries.find((c) => c.code === $('mm-country').value);
    $('mm-operator').innerHTML = '';
    for (const op of country ? country.operators : []) $('mm-operator').add(new Option(op.name, op.code));
    showTotal();
  }
  function showTotal() {
    const country = countries.find((c) => c.code === $('mm-country').value);
    const op = country?.operators.find((o) => o.code === $('mm-operator').value);
    $('mm-total').textContent = op?.total ? `You pay ${op.total}` : '';
    $('mm-phone').placeholder = country ? `+${country.dial_code} …` : '';
  }
  $('mm-country').addEventListener('change', fillOperators);
  $('mm-operator').addEventListener('change', showTotal);
  $('mm-form').addEventListener('submit', async (event) => {
    event.preventDefault();
    try {
      await kemypay.payWithMobileMoney(checkout.client_secret, {
        country: $('mm-country').value,
        operator: $('mm-operator').value,
        phone: $('mm-phone').value,
      });
      status('Approve the payment on your phone…', 'pending');
      follow();
    } catch (error) {
      status(explain(error), 'error');
    }
  });

  // ── Tabs: crypto first ──
  function showTab(which) {
    $('tab-crypto').setAttribute('aria-selected', String(which === 'crypto'));
    $('tab-mm').setAttribute('aria-selected', String(which === 'mm'));
    $('crypto-form').hidden = which !== 'crypto';
    $('mm-form').hidden = which !== 'mm';
  }
  $('tab-crypto').addEventListener('click', () => showTab('crypto'));
  $('tab-mm').addEventListener('click', () => showTab('mm'));

  $('start').addEventListener('click', async () => {
    $('start').disabled = true;
    status('Creating the payment…', 'pending');
    try {
      checkout = await createCheckout();
      const session = await kemypay.retrieveSession(checkout.client_secret);
      const hasCrypto = session.methods.includes('crypto');
      const hasMm = session.methods.includes('mobile_money') && session.mobile_money;
      $('tab-crypto').hidden = !hasCrypto;
      $('tab-mm').hidden = !hasMm;
      if (hasMm) {
        countries = session.mobile_money.countries;
        $('mm-country').innerHTML = '';
        for (const c of countries) $('mm-country').add(new Option(c.name, c.code));
        fillOperators();
      }
      if (hasCrypto) await loadCrypto();
      showTab(hasCrypto ? 'crypto' : 'mm');
      $('pay').hidden = false;
      status('');
    } catch (error) {
      status(explain(error), 'error');
      $('start').disabled = false;
    }
  });

  $('hosted').addEventListener('click', async (event) => {
    event.preventDefault();
    try {
      checkout = checkout || (await createCheckout());
      await kemypay.redirectToCheckout({ clientSecret: checkout.client_secret });
    } catch (error) {
      status(explain(error), 'error');
    }
  });
})();
