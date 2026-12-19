import type { InvoiceDetail, InvoiceSummary, PayMethod } from '../providers/billing/types';
import type { InvoiceFilter } from './schemas';

/**
 * Reglas de facturas del panel (puras, probadas en invoices.test.ts): qué se lista con cada filtro, qué
 * cuenta como pendiente y cómo se puede pagar una factura.
 */

export const PAGE_SIZE = 20;

const OPEN = ['unpaid', 'payment pending', 'collections'];
const PAID = ['paid'];
const CLOSED = ['cancelled', 'refunded'];

/** Los borradores no son facturas emitidas: el área de cliente de WHMCS tampoco los enseña. */
export function isVisibleInvoice(i: { status: string }): boolean {
  return i.status.toLowerCase() !== 'draft';
}

export function isOpenInvoice(i: { status: string }): boolean {
  return OPEN.includes(i.status.toLowerCase());
}

function matches(filter: InvoiceFilter, status: string): boolean {
  const s = status.toLowerCase();
  if (filter === 'pendientes') return OPEN.includes(s);
  if (filter === 'pagadas') return PAID.includes(s);
  if (filter === 'canceladas') return CLOSED.includes(s);
  return true;
}

function yearOf(i: InvoiceSummary): number | null {
  const y = Number((i.date ?? '').slice(0, 4));
  return Number.isInteger(y) && y > 1999 ? y : null;
}

export interface InvoiceListView {
  rows: InvoiceSummary[];
  /** Facturas que cumplen el filtro (todas las páginas). */
  total: number;
  page: number;
  pages: number;
  /** Años con facturas, del más reciente al más antiguo (para el filtro). */
  years: number[];
  counts: Record<InvoiceFilter, number>;
  /** Pendiente de pago en total (todas las páginas y años). */
  dueCents: number;
  currency: string;
}

export function invoiceListView(all: readonly InvoiceSummary[], q: { estado: InvoiceFilter; anio?: number; p: number }): InvoiceListView {
  const visible = all.filter(isVisibleInvoice).sort((a, b) => (b.date ?? '').localeCompare(a.date ?? '') || b.invoiceId - a.invoiceId);
  const byYear = q.anio ? visible.filter(i => yearOf(i) === q.anio) : visible;
  const filtered = byYear.filter(i => matches(q.estado, i.status));
  const pages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const page = Math.min(Math.max(1, q.p), pages);
  const open = visible.filter(isOpenInvoice);
  return {
    rows: filtered.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE),
    total: filtered.length,
    page,
    pages,
    years: [...new Set(visible.map(yearOf).filter((y): y is number => y !== null))].sort((a, b) => b - a),
    counts: {
      todas: byYear.length,
      pendientes: byYear.filter(i => matches('pendientes', i.status)).length,
      pagadas: byYear.filter(i => matches('pagadas', i.status)).length,
      canceladas: byYear.filter(i => matches('canceladas', i.status)).length,
    },
    dueCents: open.reduce((sum, i) => sum + i.balanceCents, 0),
    currency: visible.find(i => i.currencyCode)?.currencyCode ?? 'EUR',
  };
}

export interface BankTransferDetails {
  holder: string;
  iban: string;
  bank: string | null;
  bic: string | null;
  /** Ficticios (modo demo). */
  demo: boolean;
}

export type CardMode = 'stripe' | 'mock' | 'off';

export interface PaymentOptions {
  /** Hay algo que pagar. */
  payable: boolean;
  balanceCents: number;
  currency: string;
  /** Saldo a favor aplicable (el menor entre el saldo y lo pendiente), o null si no hay saldo. */
  credit: { availableCents: number; applicableCents: number } | null;
  /** Tarjeta guardada predeterminada con la que WHMCS puede cobrar (`CapturePayment`). */
  savedCard: { payMethodId: number; label: string } | null;
  /** Pagar ahora con tarjeta nueva (Stripe Elements). */
  card: CardMode;
  /** Datos para pagar por transferencia (si la pasarela está activa). Null si no hay datos configurados. */
  bankTransfer: { available: boolean; details: BankTransferDetails | null; reference: string };
  /** La factura se cobrará sola por domiciliación (no hay que hacer nada). */
  directDebit: { lastFour: string | null } | null;
}

export function payMethodLabel(p: PayMethod): string {
  const kind = p.type === 'bank_account' || p.type === 'remote_bank' ? 'Cuenta' : (p.cardType ?? 'Tarjeta');
  return `${kind} ···· ${p.lastFour ?? '????'}${p.expiry ? ` (caduca ${p.expiry})` : ''}`;
}

export function paymentOptions(
  invoice: InvoiceDetail,
  input: {
    creditCents: number;
    payMethods: readonly PayMethod[];
    gateways: readonly string[];
    card: CardMode;
    bankTransfer: BankTransferDetails | null;
  },
): PaymentOptions {
  const payable = isOpenInvoice(invoice) && invoice.balanceCents > 0;
  const defaultCard = input.payMethods.find(p => p.isDefault && (p.type === 'card' || p.type === 'remote_card'));
  const debitMethod = input.payMethods.find(p => p.type === 'bank_account' || p.type === 'remote_bank');
  return {
    payable,
    balanceCents: invoice.balanceCents,
    currency: invoice.currencyCode ?? 'EUR',
    credit: payable && input.creditCents > 0 ? { availableCents: input.creditCents, applicableCents: Math.min(input.creditCents, invoice.balanceCents) } : null,
    savedCard: payable && defaultCard ? { payMethodId: defaultCard.payMethodId, label: payMethodLabel(defaultCard) } : null,
    card: payable ? input.card : 'off',
    bankTransfer: {
      available: payable && (input.gateways.length === 0 || input.gateways.includes('banktransfer')),
      details: input.bankTransfer,
      reference: `Factura ${invoice.invoiceNumber ?? invoice.invoiceId}`,
    },
    directDebit: payable && invoice.paymentMethod === 'directdebit' ? { lastFour: debitMethod?.lastFour ?? null } : null,
  };
}

/** Un pago de Stripe ya está registrado en WHMCS si la factura tiene esa transacción. */
export function hasTransaction(invoice: InvoiceDetail, transactionId: string): boolean {
  return invoice.transactions.some(t => t.transactionId === transactionId);
}

/** Fecha y hora en el formato de WHMCS (`AAAA-MM-DD hh:mm:ss`, UTC). */
export function whmcsDateTime(d: Date): string {
  return d.toISOString().slice(0, 19).replace('T', ' ');
}
