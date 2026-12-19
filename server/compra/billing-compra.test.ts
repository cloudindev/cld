import { describe, expect, it } from 'vitest';
import { HttpBilling } from '../providers/billing/http';
import { MockBilling } from '../providers/billing/mock';

// Acciones de WHMCS que añade la compra: UpdateClientDomain (registrador) y AddInvoicePayment.
type Call = { action: string; body: URLSearchParams };
function fakeFetch(calls: Call[], payload: unknown = { result: 'success' }): typeof fetch {
  return (async (_url: string | URL | Request, init?: RequestInit) => {
    const body = new URLSearchParams(String(init?.body ?? ''));
    calls.push({ action: body.get('action') ?? '', body });
    return new Response(JSON.stringify(payload), { status: 200, headers: { 'content-type': 'application/json' } });
  }) as typeof fetch;
}
const base = { apiUrl: 'https://panel.example/includes/api.php', identifier: 'ID', secret: 'SECRET', sleepImpl: async () => {} };

describe('WHMCS para la compra', () => {
  it('con WHMCS_WRITE_ENABLED apagado no se envía nada', async () => {
    const calls: Call[] = [];
    const b = new HttpBilling({ ...base, writeEnabled: false, fetchImpl: fakeFetch(calls) });
    await expect(b.setDomainRegistrar(10, 'dondominio')).rejects.toMatchObject({ kind: 'writes_disabled' });
    await expect(b.recordInvoicePayment({ invoiceId: 1, transactionId: 'pi_1', amountCents: 1210, gateway: 'stripe' })).rejects.toMatchObject({ kind: 'writes_disabled' });
    await expect(b.addOrder({ clientId: 9001, paymentMethod: 'stripe', products: [{ pid: 1, billingCycle: 'annually' }] })).rejects.toMatchObject({ kind: 'writes_disabled' });
    expect(calls).toEqual([]);
  });

  it('con escrituras: parámetros de la documentación de WHMCS, sin reintentos', async () => {
    const calls: Call[] = [];
    const b = new HttpBilling({ ...base, writeEnabled: true, fetchImpl: fakeFetch(calls) });
    await b.setDomainRegistrar(10, 'dondominio');
    await b.recordInvoicePayment({ invoiceId: 77, transactionId: 'pi_123', amountCents: 1210, gateway: 'stripe' });
    expect(calls.map(c => c.action)).toEqual(['UpdateClientDomain', 'AddInvoicePayment']);
    expect(calls[0]!.body.get('domainid')).toBe('10');
    expect(calls[0]!.body.get('registrar')).toBe('dondominio');
    expect(calls[1]!.body.get('invoiceid')).toBe('77');
    expect(calls[1]!.body.get('transid')).toBe('pi_123');
    expect(calls[1]!.body.get('amount')).toBe('12.10');
    expect(calls[1]!.body.get('gateway')).toBe('stripe');
  });

  it('AddOrder: alojamiento con dominio nuevo y transferencia con EPP', async () => {
    const calls: Call[] = [];
    const b = new HttpBilling({ ...base, writeEnabled: true, fetchImpl: fakeFetch(calls, { result: 'success', orderid: 5, invoiceid: 6, serviceids: '7', domainids: '8,9' }) });
    const r = await b.addOrder({
      clientId: 9001,
      paymentMethod: 'banktransfer',
      products: [{ pid: 1, billingCycle: 'annually', domain: 'nuevo-demo.es' }],
      domains: [{ domain: 'nuevo-demo.es', type: 'register', years: 1 }, { domain: 'viejo-demo.com', type: 'transfer', years: 1, eppCode: 'X1' }],
    });
    expect(r).toEqual({ orderId: 5, invoiceId: 6, serviceIds: [7], domainIds: [8, 9] });
    const body = calls[0]!.body;
    expect(calls).toHaveLength(1);
    expect(body.get('pid[0]')).toBe('1');
    expect(body.get('domain[0]')).toBe('nuevo-demo.es');
    expect(body.get('domaintype[1]')).toBe('register');
    expect(body.get('domaintype[2]')).toBe('transfer');
    expect(body.get('eppcode[2]')).toBe('X1');
  });

  it('simulado: el pago deja la factura pagada y no admite el mismo id dos veces', async () => {
    const b = new MockBilling();
    const order = await b.addOrder({ clientId: 9001, paymentMethod: 'stripe', domains: [{ domain: 'nuevo-demo.es', type: 'register', years: 1 }] });
    const invoice = (await b.getInvoice(order.invoiceId!))!;
    await b.setDomainRegistrar(order.domainIds[0]!, 'dondominio');
    expect((await b.listDomains(9001)).find(d => d.domainId === order.domainIds[0])?.registrar).toBe('dondominio');
    await b.recordInvoicePayment({ invoiceId: invoice.invoiceId, transactionId: 'pi_a', amountCents: invoice.balanceCents, gateway: 'stripe' });
    expect((await b.getInvoice(invoice.invoiceId))?.status).toBe('Paid');
    await expect(b.recordInvoicePayment({ invoiceId: invoice.invoiceId, transactionId: 'pi_a', amountCents: 1, gateway: 'stripe' })).rejects.toMatchObject({ kind: 'api_error' });
  });
});
