import { describe, expect, it } from 'vitest';
import type { InvoiceDetail, InvoiceSummary, PayMethod } from '../providers/billing/types';
import { invoiceListView, PAGE_SIZE, paymentOptions } from './invoices';
import { escapeHtml, printableInvoiceHtml } from './printable';

function inv(id: number, status: string, date: string, total = 1000): InvoiceSummary {
  const open = ['Unpaid', 'Payment Pending'].includes(status);
  return { invoiceId: id, invoiceNumber: `CLD-${id}`, clientId: 9001, status, date, dueDate: date, datePaid: null, subtotalCents: total, taxCents: 0, creditCents: 0, totalCents: total, balanceCents: open ? total : 0, currencyCode: 'EUR', paymentMethod: 'stripe' };
}

describe('lista de facturas', () => {
  const all = [inv(1, 'Paid', '2025-03-01'), inv(2, 'Unpaid', '2026-11-01', 500), inv(3, 'Draft', '2026-12-01'), inv(4, 'Cancelled', '2026-01-10'), inv(5, 'Refunded', '2026-02-10'), inv(6, 'Payment Pending', '2026-12-10', 250)];

  it('oculta los borradores y ordena de más reciente a más antigua', () => {
    const v = invoiceListView(all, { estado: 'todas', p: 1 });
    expect(v.rows.map(r => r.invoiceId)).toEqual([6, 2, 5, 4, 1]);
    expect(v.counts).toEqual({ todas: 5, pendientes: 2, pagadas: 1, canceladas: 2 });
    expect(v.dueCents).toBe(750);
    expect(v.years).toEqual([2026, 2025]);
  });
  it('filtra por estado y año', () => {
    expect(invoiceListView(all, { estado: 'pendientes', p: 1 }).rows.map(r => r.invoiceId)).toEqual([6, 2]);
    expect(invoiceListView(all, { estado: 'todas', anio: 2025, p: 1 }).rows.map(r => r.invoiceId)).toEqual([1]);
    expect(invoiceListView(all, { estado: 'canceladas', anio: 2025, p: 1 }).total).toBe(0);
  });
  it('pagina y corrige páginas fuera de rango', () => {
    const many = Array.from({ length: PAGE_SIZE * 2 + 3 }, (_, i) => inv(i + 1, 'Paid', `2026-01-${String((i % 28) + 1).padStart(2, '0')}`));
    const last = invoiceListView(many, { estado: 'todas', p: 99 });
    expect(last.pages).toBe(3);
    expect(last.page).toBe(3);
    expect(last.rows).toHaveLength(3);
  });
});

describe('opciones de pago', () => {
  const detail = (status = 'Unpaid', balance = 2000, method = 'stripe'): InvoiceDetail => ({ ...inv(10, status, '2026-12-01', 2000), balanceCents: balance, paymentMethod: method, lines: [], transactions: [], notes: null });
  const card: PayMethod = { payMethodId: 1, clientId: 9001, type: 'remote_card', description: 'x', gateway: 'stripe', lastFour: '4242', expiry: '08/28', cardType: 'Visa', isDefault: true };
  const bank: PayMethod = { ...card, payMethodId: 2, type: 'bank_account', lastFour: '0042', expiry: null, cardType: null, isDefault: false };

  it('saldo, tarjeta guardada, tarjeta nueva y transferencia', () => {
    const o = paymentOptions(detail(), { creditCents: 1500, payMethods: [card, bank], gateways: ['stripe', 'banktransfer'], card: 'mock', bankTransfer: null });
    expect(o.payable).toBe(true);
    expect(o.credit).toEqual({ availableCents: 1500, applicableCents: 1500 });
    expect(o.savedCard?.label).toBe('Visa ···· 4242 (caduca 08/28)');
    expect(o.card).toBe('mock');
    expect(o.bankTransfer).toMatchObject({ available: true, reference: 'Factura CLD-10' });
    expect(o.directDebit).toBeNull();
  });
  it('el saldo aplicable no pasa de lo pendiente; domiciliación', () => {
    const o = paymentOptions(detail('Unpaid', 900, 'directdebit'), { creditCents: 5000, payMethods: [bank], gateways: [], card: 'off', bankTransfer: null });
    expect(o.credit?.applicableCents).toBe(900);
    expect(o.savedCard).toBeNull();
    expect(o.directDebit).toEqual({ lastFour: '0042' });
  });
  it('una factura pagada no ofrece nada', () => {
    const o = paymentOptions(detail('Paid', 0), { creditCents: 5000, payMethods: [card], gateways: ['banktransfer'], card: 'stripe', bankTransfer: null });
    expect(o).toMatchObject({ payable: false, credit: null, savedCard: null, card: 'off', directDebit: null });
    expect(o.bankTransfer.available).toBe(false);
  });
});

describe('copia imprimible', () => {
  it('escapa todo lo que viene de WHMCS', () => {
    expect(escapeHtml(`<script>"x"&'y'</script>`)).toBe('&lt;script&gt;&quot;x&quot;&amp;&#39;y&#39;&lt;/script&gt;');
    const html = printableInvoiceHtml(
      { ...inv(10, 'Unpaid', '2026-12-01'), lines: [{ id: 1, type: 'Hosting', relId: null, description: '<img src=x onerror=alert(1)>', amountCents: 1000, taxed: true }], transactions: [], notes: null },
      { firstName: 'Ana', lastName: '<b>Demo</b>', companyName: null, address1: 'Calle 1', address2: null, city: 'Oviedo', state: 'Asturias', postcode: '33001', country: 'ES', taxId: null },
    );
    expect(html).not.toContain('<img src=x');
    expect(html).not.toContain('<b>Demo</b>');
    expect(html).toContain('&lt;img src=x onerror=alert(1)&gt;');
    expect(html).toContain('Cloudin Hosting S.L.');
  });
});
