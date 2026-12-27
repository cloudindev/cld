import { describe, expect, it, vi } from 'vitest';
import type { AuditEntry } from '../audit';
import type { CartItem } from '../db/schema';
import { ProviderError } from '../providers/errors';
import { MockBilling } from '../providers/billing/mock';
import { MockPayments } from '../providers/payment/mock';
import type { Billing } from '../providers/billing/types';
import { confirmCardPayment, orderInvoice, placeOrder, startCardPayment, type Buyer, type CartRow, type CheckoutStore } from './order-core';

class MemoryStore implements CheckoutStore {
  carts = new Map<string, CartRow>();
  add(cart: Partial<CartRow> & { id: string; items: CartItem[] }): CartRow {
    const row: CartRow = { accountId: null, status: 'open', paymentMethod: null, whmcsOrderId: null, whmcsInvoiceId: null, quote: null, ...cart };
    this.carts.set(row.id, row);
    return row;
  }
  async claimForOrder(id: string, accountId: string) {
    const c = this.carts.get(id);
    if (!c || c.status !== 'open' || (c.accountId !== null && c.accountId !== accountId)) return null;
    c.status = 'submitted';
    c.accountId = accountId;
    return { ...c };
  }
  async release(id: string) {
    const c = this.carts.get(id)!;
    if (c.status === 'submitted') c.status = 'open';
  }
  async markOrdered(id: string, data: { orderId: number; invoiceId: number | null; paymentMethod: string; quote: CartRow['quote'] }) {
    Object.assign(this.carts.get(id)!, { whmcsOrderId: data.orderId, whmcsInvoiceId: data.invoiceId, paymentMethod: data.paymentMethod, quote: data.quote });
  }
  async markFailed(id: string) {
    this.carts.get(id)!.status = 'failed';
  }
  async markPaid(id: string) {
    this.carts.get(id)!.status = 'paid';
  }
}

const A: Buyer = { accountId: 'acc-a', clientId: 9001, email: 'demo@cloudin.test', ip: '192.0.2.1' };
const B: Buyer = { accountId: 'acc-b', clientId: 9002, email: 'otro@cloudin.test', ip: '192.0.2.2' };
const ITEMS: CartItem[] = [
  { kind: 'product', pid: 298, billingCycle: 'annually', domain: 'espiga-nueva-demo.es' },
  { kind: 'domain', action: 'register', domain: 'espiga-nueva-demo.es', years: 1 },
];

function setup(billing: Billing = new MockBilling()) {
  const store = new MemoryStore();
  const audits: AuditEntry[] = [];
  const deps = { billing, store, audit: async (e: AuditEntry) => void audits.push(e), newDomainRegistrar: 'dondominio' };
  return { store, audits, deps, billing };
}

describe('pedido (AddOrder)', () => {
  it('crea el pedido del cliente de la sesión, fija DonDominio y guarda la factura', async () => {
    const { store, audits, deps, billing } = setup();
    const cart = store.add({ id: 'c1', items: ITEMS });
    const r = await placeOrder(deps, A, cart, { paymentMethod: 'banktransfer', eppCodes: {} });
    expect(r.kind).toBe('ok');
    if (r.kind !== 'ok') return;
    const saved = store.carts.get('c1')!;
    expect(saved).toMatchObject({ status: 'submitted', accountId: 'acc-a', whmcsOrderId: r.orderId, whmcsInvoiceId: r.invoiceId, paymentMethod: 'banktransfer' });
    expect(saved.quote?.totalCents).toBeGreaterThan(0);
    const invoice = await billing.getInvoice(r.invoiceId!);
    expect(invoice?.clientId).toBe(9001);
    const domain = (await billing.listDomains(9001)).find(d => d.domain === 'espiga-nueva-demo.es');
    expect(domain?.registrar).toBe('dondominio');
    expect((await billing.listServices(9001)).some(s => s.domain === 'espiga-nueva-demo.es' && s.status === 'Pending')).toBe(true);
    expect(audits.at(-1)).toMatchObject({ action: 'compra.pedido.crear', result: 'success', targetType: 'order', whmcsClientId: 9001 });
  });

  it('un doble envío no crea dos pedidos', async () => {
    const { store, deps, billing } = setup();
    const cart = store.add({ id: 'c1', items: ITEMS });
    const spy = vi.spyOn(billing, 'addOrder');
    const [r1, r2] = await Promise.all([
      placeOrder(deps, A, cart, { paymentMethod: 'banktransfer', eppCodes: {} }),
      placeOrder(deps, A, cart, { paymentMethod: 'banktransfer', eppCodes: {} }),
    ]);
    expect([r1.kind, r2.kind].sort()).toEqual(['already_submitted', 'ok']);
    expect(spy).toHaveBeenCalledTimes(1);
    expect((await placeOrder(deps, A, store.carts.get('c1')!, { paymentMethod: 'banktransfer', eppCodes: {} })).kind).toBe('already_submitted');
  });

  it('otro cliente no puede pedir con el carrito de una cuenta', async () => {
    const { store, audits, deps, billing } = setup();
    const cart = store.add({ id: 'c1', items: ITEMS, accountId: 'acc-a' });
    const spy = vi.spyOn(billing, 'addOrder');
    const r = await placeOrder(deps, B, cart, { paymentMethod: 'banktransfer', eppCodes: {} });
    expect(r.kind).toBe('error');
    expect(spy).not.toHaveBeenCalled();
    expect(store.carts.get('c1')!.status).toBe('open');
    expect(audits[0]).toMatchObject({ action: 'security.ownership_denied', accountId: 'acc-b', result: 'denied' });
  });

  it('con las escrituras apagadas no se envía nada', async () => {
    const { store, deps, billing } = setup(new MockBilling({ writeEnabled: false }));
    const spy = vi.spyOn(billing, 'addOrder');
    const r = await placeOrder(deps, A, store.add({ id: 'c1', items: ITEMS }), { paymentMethod: 'stripe', eppCodes: {} });
    expect(r.kind).toBe('writes_disabled');
    expect(spy).not.toHaveBeenCalled();
    expect(store.carts.get('c1')!.status).toBe('open');
  });

  it('carrito incompleto o transferencia sin EPP: error sin pedir', async () => {
    const { store, deps } = setup();
    expect(await placeOrder(deps, A, store.add({ id: 'c1', items: [{ kind: 'product', pid: 298, billingCycle: 'annually' }] }), { paymentMethod: 'stripe', eppCodes: {} })).toEqual({ kind: 'error', message: 'Elige el dominio de Hosting S.' });
    const r = await placeOrder(deps, A, store.add({ id: 'c2', items: [{ kind: 'domain', action: 'transfer', domain: 'mio-demo.com', years: 1 }] }), { paymentMethod: 'stripe', eppCodes: {} });
    expect(r).toEqual({ kind: 'error', message: 'Falta el código de transferencia de mio-demo.com.' });
    expect(store.carts.get('c2')!.status).toBe('open');
  });

  it('si WHMCS no contesta, el carrito queda «failed» y no se reintenta', async () => {
    const { store, audits, deps, billing } = setup();
    const spy = vi.spyOn(billing, 'addOrder').mockRejectedValue(new ProviderError('sin respuesta', { provider: 'whmcs', action: 'AddOrder', kind: 'timeout' }));
    const r = await placeOrder(deps, A, store.add({ id: 'c1', items: ITEMS }), { paymentMethod: 'stripe', eppCodes: {} });
    expect(r.kind).toBe('unknown');
    expect(spy).toHaveBeenCalledTimes(1);
    expect(store.carts.get('c1')!.status).toBe('failed');
    expect(audits.at(-1)).toMatchObject({ result: 'failure' });
  });

  it('si WHMCS rechaza el pedido, el carrito vuelve a estar abierto', async () => {
    const { store, deps, billing } = setup();
    vi.spyOn(billing, 'addOrder').mockRejectedValue(new ProviderError('Invalid Permissions', { provider: 'whmcs', action: 'AddOrder', kind: 'permission_denied' }));
    const r = await placeOrder(deps, A, store.add({ id: 'c1', items: ITEMS }), { paymentMethod: 'stripe', eppCodes: {} });
    expect(r.kind).toBe('error');
    expect(store.carts.get('c1')!.status).toBe('open');
  });
});

describe('pago con tarjeta', () => {
  async function ordered(billing = new MockBilling()) {
    const s = setup(billing);
    const cart = s.store.add({ id: 'c1', items: ITEMS });
    const r = await placeOrder(s.deps, A, cart, { paymentMethod: 'stripe', eppCodes: {} });
    if (r.kind !== 'ok') throw new Error('sin pedido');
    const payments = new MockPayments();
    return { ...s, payments, pdeps: { billing: s.billing, payments, store: s.store, audit: s.deps.audit }, cart: () => s.store.carts.get('c1')! };
  }

  it('cobra lo pendiente de la factura de WHMCS y lo apunta', async () => {
    const o = await ordered();
    const started = await startCardPayment(o.pdeps, A, o.cart());
    expect(started.kind).toBe('ok');
    if (started.kind !== 'ok') return;
    const invoice = await o.billing.getInvoice(o.cart().whmcsInvoiceId!);
    expect(started.amountCents).toBe(invoice!.balanceCents);
    expect(await confirmCardPayment(o.pdeps, A, o.cart(), started.paymentIntentId)).toEqual({ kind: 'paid' });
    expect((await o.billing.getInvoice(invoice!.invoiceId))?.status).toBe('Paid');
    expect(o.cart().status).toBe('paid');
    // Repetir la confirmación no duplica el pago.
    expect(await confirmCardPayment(o.pdeps, A, o.cart(), started.paymentIntentId)).toEqual({ kind: 'paid' });
    expect((await o.billing.getInvoice(invoice!.invoiceId))?.transactions).toHaveLength(1);
  });

  it('otro cliente no ve ni paga la factura del pedido', async () => {
    const o = await ordered();
    expect(await startCardPayment(o.pdeps, B, o.cart())).toEqual({ kind: 'not_found' });
    expect(await orderInvoice(o.pdeps, B, o.cart())).toEqual({ kind: 'not_found' });
    // Aunque tuviera el carrito con su cuenta, la factura es de 9001: se audita y se niega.
    const stolen = { ...o.cart(), accountId: B.accountId };
    expect(await orderInvoice(o.pdeps, B, stolen)).toEqual({ kind: 'not_found' });
    expect(o.audits.at(-1)).toMatchObject({ action: 'security.ownership_denied', targetType: 'invoice', accountId: 'acc-b' });
  });

  it('un pago de otra factura no sirve', async () => {
    const o = await ordered();
    const foreign = await o.payments.createInvoicePayment({ invoiceId: 1, clientId: 9002, amountCents: 100, currency: 'EUR', customerEmail: 'x@cloudin.test' });
    expect(await confirmCardPayment(o.pdeps, A, o.cart(), foreign.paymentIntentId)).toEqual({ kind: 'not_found' });
    expect(await confirmCardPayment(o.pdeps, A, o.cart(), 'pi_desconocido')).toEqual({ kind: 'not_found' });
    expect(await confirmCardPayment(o.pdeps, A, o.cart(), 'no-es-un-id')).toMatchObject({ kind: 'failed' });
  });

  it('cobrado pero WHMCS no deja apuntarlo: se avisa y queda auditado', async () => {
    const o = await ordered();
    const started = await startCardPayment(o.pdeps, A, o.cart());
    if (started.kind !== 'ok') throw new Error('sin pago');
    vi.spyOn(o.billing, 'recordInvoicePayment').mockRejectedValue(new ProviderError('off', { provider: 'whmcs', action: 'AddInvoicePayment', kind: 'writes_disabled' }));
    expect(await confirmCardPayment(o.pdeps, A, o.cart(), started.paymentIntentId)).toEqual({ kind: 'paid_pending_record' });
    expect(o.audits.at(-1)).toMatchObject({ action: 'compra.pago.apuntar', result: 'skipped' });
  });
});
