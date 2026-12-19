import { describe, expect, it } from 'vitest';
import { StripeHttpPayments, STRIPE_API, stripeForm } from '../providers/payment/stripe-http';
import { isProviderError } from '../providers/errors';
import { HttpBilling } from '../providers/billing/http';

type Call = { url: string; method: string; headers: Record<string, string>; body: string };

function fakeStripe(routes: Record<string, { status?: number; body: unknown }>, calls: Call[]): typeof fetch {
  return (async (url: string | URL | Request, init?: RequestInit) => {
    const u = String(url);
    calls.push({ url: u, method: init?.method ?? 'GET', headers: (init?.headers ?? {}) as Record<string, string>, body: String(init?.body ?? '') });
    const key = `${init?.method ?? 'GET'} ${u.replace(STRIPE_API, '').split('?')[0]}`;
    const r = routes[key];
    if (!r) return new Response(JSON.stringify({ error: { type: 'invalid_request_error', message: 'no route' } }), { status: 404 });
    return new Response(JSON.stringify(r.body), { status: r.status ?? 200 });
  }) as typeof fetch;
}

describe('Stripe por HTTP', () => {
  it('codifica como Stripe (metadata[…], listas[])', () => {
    expect(stripeForm({ amount: 1210, metadata: { a: 1, b: undefined }, payment_method_types: ['card'], skip: undefined })).toBe('amount=1210&metadata%5Ba%5D=1&payment_method_types%5B0%5D=card');
  });

  it('cliente de Stripe: lo busca por id de WHMCS y, si no existe, lo crea con clave de idempotencia', async () => {
    const calls: Call[] = [];
    const s = new StripeHttpPayments({ secretKey: 'sk_test_x', publishableKey: 'pk_test_x', fetchImpl: fakeStripe({ 'GET /customers/search': { body: { data: [] } }, 'POST /customers': { body: { id: 'cus_123456' } } }, calls) });
    expect(await s.ensureCustomer({ clientId: 9001, email: 'demo@cloudin.test', name: 'Demo' })).toEqual({ customerId: 'cus_123456' });
    expect(decodeURIComponent(calls[0]!.url)).toContain("metadata['whmcs_client_id']:'9001'");
    expect(calls[0]!.headers.authorization).toBe('Bearer sk_test_x');
    expect(calls[1]!.headers['idempotency-key']).toBe('cld-cus-9001');
    expect(new URLSearchParams(calls[1]!.body).get('metadata[whmcs_client_id]')).toBe('9001');
  });

  it('PaymentIntent: importe de WHMCS, factura en metadata, y lectura sin secreto', async () => {
    const calls: Call[] = [];
    const s = new StripeHttpPayments({
      secretKey: 'sk_test_x',
      publishableKey: null,
      fetchImpl: fakeStripe(
        {
          'GET /customers/search': { body: { data: [{ id: 'cus_123456' }] } },
          'POST /payment_intents': { body: { id: 'pi_1234567', client_secret: 'pi_1234567_secret_x', status: 'requires_payment_method', amount: 10769, currency: 'eur', metadata: {} } },
          'GET /payment_intents/pi_1234567': { body: { id: 'pi_1234567', client_secret: 'pi_1234567_secret_x', status: 'succeeded', amount: 10769, currency: 'eur', metadata: { whmcs_invoice_id: '20007' } } },
        },
        calls,
      ),
    });
    const pi = await s.createInvoicePayment({ invoiceId: 20007, clientId: 9001, amountCents: 10769, currency: 'EUR', customerEmail: 'demo@cloudin.test' });
    expect(pi).toEqual({ paymentIntentId: 'pi_1234567', clientSecret: 'pi_1234567_secret_x', status: 'requires_payment_method' });
    const body = new URLSearchParams(calls[1]!.body);
    expect(body.get('amount')).toBe('10769');
    expect(body.get('currency')).toBe('eur');
    expect(body.get('metadata[whmcs_invoice_id]')).toBe('20007');
    expect(calls[1]!.headers['idempotency-key']).toMatch(/^cld-inv-20007-10769-\d{4}-\d{2}-\d{2}$/);
    const read = await s.getPayment('pi_1234567');
    expect(read).toMatchObject({ status: 'succeeded', amountCents: 10769, invoiceId: 20007, clientSecret: '' });
  });

  it('SetupIntent y tarjeta: solo marca, 4 últimos y caducidad', async () => {
    const calls: Call[] = [];
    const s = new StripeHttpPayments({
      secretKey: 'sk_test_x',
      publishableKey: 'pk_test_x',
      fetchImpl: fakeStripe(
        {
          'POST /setup_intents': { body: { id: 'seti_1234567', client_secret: 'seti_1234567_secret', status: 'requires_payment_method', customer: 'cus_123456', payment_method: null } },
          'GET /setup_intents/seti_1234567': { body: { id: 'seti_1234567', status: 'succeeded', customer: { id: 'cus_123456' }, payment_method: 'pm_1234567' } },
          'GET /payment_methods/pm_1234567': { body: { id: 'pm_1234567', card: { brand: 'visa', last4: '4242', exp_month: 8, exp_year: 2028, fingerprint: 'nope' } } },
        },
        calls,
      ),
    });
    expect(await s.createSetupIntent('cus_123456')).toEqual({ setupIntentId: 'seti_1234567', clientSecret: 'seti_1234567_secret', publishableKey: 'pk_test_x' });
    expect(new URLSearchParams(calls[0]!.body).get('usage')).toBe('off_session');
    expect(await s.getSetupIntent('seti_1234567')).toEqual({ setupIntentId: 'seti_1234567', status: 'succeeded', customerId: 'cus_123456', paymentMethodId: 'pm_1234567' });
    expect(await s.describePaymentMethod('pm_1234567')).toEqual({ paymentMethodId: 'pm_1234567', brand: 'visa', lastFour: '4242', expiry: '08/28' });
  });

  it('errores: tipos de ProviderError y nada del mensaje de Stripe; ids del navegador comprobados', async () => {
    const calls: Call[] = [];
    const s = new StripeHttpPayments({ secretKey: 'sk_test_x', publishableKey: null, fetchImpl: fakeStripe({ 'POST /setup_intents': { status: 401, body: { error: { type: 'invalid_request_error', message: 'Invalid API Key provided: sk_test_x' } } } }, calls) });
    const e = await s.createSetupIntent('cus_123456').catch((x: unknown) => x);
    expect(isProviderError(e) && e.kind).toBe('permission_denied');
    expect(isProviderError(e) && e.message).not.toContain('sk_test_x');
    const bad = await s.getPayment('pi_123/../../customers').catch((x: unknown) => x);
    expect(isProviderError(bad) && bad.kind).toBe('not_found');
    expect(calls).toHaveLength(1);
  });
});

describe('WHMCS: cobro de facturas', () => {
  const base = { apiUrl: 'https://panel.example/includes/api.php', identifier: 'ID', secret: 'SECRET', sleepImpl: async () => {} };
  function fake(calls: URLSearchParams[]): typeof fetch {
    return (async (_url: string | URL | Request, init?: RequestInit) => {
      calls.push(new URLSearchParams(String(init?.body ?? '')));
      return new Response(JSON.stringify({ result: 'success' }), { status: 200 });
    }) as typeof fetch;
  }

  it('AddInvoicePayment y CapturePayment con los campos de la documentación', async () => {
    const calls: URLSearchParams[] = [];
    const b = new HttpBilling({ ...base, writeEnabled: true, fetchImpl: fake(calls) });
    await b.addInvoicePayment({ invoiceId: 20007, transactionId: 'pi_1234567', gateway: 'stripe', amountCents: 10769, date: '2026-12-19 10:00:00' });
    expect(Object.fromEntries(calls[0]!)).toMatchObject({ action: 'AddInvoicePayment', invoiceid: '20007', transid: 'pi_1234567', gateway: 'stripe', amount: '107.69', date: '2026-12-19 10:00:00' });
    await b.capturePayment(20007);
    expect(Object.fromEntries(calls[1]!)).toMatchObject({ action: 'CapturePayment', invoiceid: '20007' });
  });

  it('con WHMCS_WRITE_ENABLED apagado no sale ninguna llamada', async () => {
    const calls: URLSearchParams[] = [];
    const b = new HttpBilling({ ...base, writeEnabled: false, fetchImpl: fake(calls) });
    const e1 = await b.capturePayment(1).catch((x: unknown) => x);
    const e2 = await b.addInvoicePayment({ invoiceId: 1, transactionId: 'pi_1234567', gateway: 'stripe', amountCents: 1, date: '2026-12-19 10:00:00' }).catch((x: unknown) => x);
    expect(isProviderError(e1) && e1.kind).toBe('writes_disabled');
    expect(isProviderError(e2) && e2.kind).toBe('writes_disabled');
    expect(calls).toHaveLength(0);
  });
});
