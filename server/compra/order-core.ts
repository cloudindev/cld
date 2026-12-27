import type { AuditEntry } from '../audit';
import type { CartItem } from '../db/schema';
import { isOwnedBy } from '../guards/ownership-core';
import { isProviderError } from '../providers/errors';
import type { Billing, InvoiceDetail } from '../providers/billing/types';
import type { PaymentProvider } from '../providers/payment/types';
import { buildOrderInput, buildQuote, canUseCart, CartError, type CheckoutPaymentMethod } from './cart-core';
import { purchaseName } from './catalog';

/**
 * Pedido y pago de la compra, con las dependencias inyectadas (WHMCS, pagos, almacén del carrito y
 * auditoría) para probarlo con Vitest sin red ni base de datos. El cableado real está en ./order.ts.
 *
 * Reglas:
 *  - El carrito solo lo usa su cuenta (`canUseCart`); el cliente de WHMCS sale SIEMPRE de la sesión.
 *  - Precios y líneas se vuelven a calcular con el catálogo de WHMCS justo antes de pedir.
 *  - `AddOrder` se envía una sola vez: el carrito pasa de `open` a `submitted` de forma atómica antes de
 *    llamar, y nunca se reintenta. Si la llamada falla sin saber si WHMCS creó el pedido, el carrito queda
 *    en `failed` y se pide al cliente que lo revise (o abra un ticket) en vez de repetirlo.
 *  - Los dominios nuevos se marcan con el registrador DonDominio (`UpdateClientDomain`).
 *  - Un pago con tarjeta solo se apunta en WHMCS si la pasarela confirma que se cobró, por el importe que
 *    dice la pasarela y para la factura de ESTE pedido y de ESTE cliente.
 */

export interface CartRow {
  id: string;
  accountId: string | null;
  status: 'open' | 'submitted' | 'paid' | 'abandoned' | 'failed';
  items: CartItem[];
  paymentMethod: string | null;
  whmcsOrderId: number | null;
  whmcsInvoiceId: number | null;
  quote: { subtotalCents: number; taxCents: number; totalCents: number } | null;
}

export interface CheckoutStore {
  /** `open` → `submitted` y se asigna la cuenta, en una sola sentencia. Null si ya no estaba abierto o es de otra cuenta. */
  claimForOrder(cartId: string, accountId: string): Promise<CartRow | null>;
  /** El pedido NO se ha creado: el carrito vuelve a `open`. */
  release(cartId: string): Promise<void>;
  markOrdered(cartId: string, data: { orderId: number; invoiceId: number | null; paymentMethod: CheckoutPaymentMethod; quote: CartRow['quote'] }): Promise<void>;
  markFailed(cartId: string): Promise<void>;
  markPaid(cartId: string): Promise<void>;
}

export interface Buyer {
  accountId: string;
  clientId: number;
  email: string;
  ip: string | null;
}

export interface OrderDeps {
  billing: Billing;
  store: CheckoutStore;
  audit: (entry: AuditEntry) => Promise<void>;
  /** Registrador de los dominios nuevos (decisión del propietario: DonDominio). */
  newDomainRegistrar: string;
  warn?: (event: string, fields: Record<string, unknown>) => void;
}

export type PlaceOrderResult =
  | { kind: 'ok'; orderId: number; invoiceId: number | null; paymentMethod: CheckoutPaymentMethod }
  | { kind: 'error'; message: string }
  | { kind: 'writes_disabled' }
  | { kind: 'already_submitted' }
  /** La llamada a WHMCS se cortó: puede que el pedido exista. No se repite. */
  | { kind: 'unknown'; message: string };

const NOT_FOUND = 'No encontramos ese carrito. Vuelve a empezar la compra.';
const UNKNOWN_OUTCOME = 'No hemos podido confirmar si el pedido se ha creado. No lo repitas: revisa «Pedidos» en tu panel dentro de unos minutos o abre un ticket y lo comprobamos.';

export async function placeOrder(
  deps: OrderDeps,
  buyer: Buyer,
  cart: CartRow,
  input: { paymentMethod: CheckoutPaymentMethod; eppCodes: Readonly<Record<string, string>> },
): Promise<PlaceOrderResult> {
  const who = { accountId: buyer.accountId, whmcsClientId: buyer.clientId };
  if (!canUseCart(cart, buyer.accountId)) {
    await deps.audit({ ...who, action: 'security.ownership_denied', targetType: 'cart', targetId: cart.id, result: 'denied' });
    return { kind: 'error', message: NOT_FOUND };
  }
  if (cart.status !== 'open') return { kind: 'already_submitted' };
  if (!deps.billing.writeEnabled) return { kind: 'writes_disabled' };

  const pids = [...new Set(cart.items.flatMap(it => (it.kind === 'product' ? [it.pid] : [])))];
  let orderInput;
  try {
    const [products, tlds] = await Promise.all([
      pids.length ? deps.billing.listProducts({ pids }) : Promise.resolve([]),
      cart.items.some(it => it.kind === 'domain') ? deps.billing.listTldPricing() : Promise.resolve([]),
    ]);
    const quote = buildQuote(cart.items, products.map(p => ({ ...p, name: purchaseName(p.pid, p.name) })), tlds);
    if (quote.issues.length > 0) return { kind: 'error', message: quote.issues[0]!.message };
    orderInput = buildOrderInput(cart.items, { clientId: buyer.clientId, paymentMethod: input.paymentMethod, eppCodes: input.eppCodes, clientIp: buyer.ip });
  } catch (error) {
    if (error instanceof CartError) return { kind: 'error', message: error.message };
    if (isProviderError(error)) return { kind: 'error', message: error.customerMessage };
    throw error;
  }

  const claimed = await deps.store.claimForOrder(cart.id, buyer.accountId);
  if (!claimed) return { kind: 'already_submitted' };

  let result;
  try {
    result = await deps.billing.addOrder(orderInput);
  } catch (error) {
    const kind = isProviderError(error) ? error.kind : 'unknown';
    // Sin respuesta clara de WHMCS: el pedido puede existir. No se libera el carrito para no duplicarlo.
    if (!isProviderError(error) || ['network', 'timeout', 'server_error', 'invalid_response'].includes(error.kind)) {
      await deps.store.markFailed(cart.id);
      await deps.audit({ ...who, action: 'compra.pedido.crear', targetType: 'cart', targetId: cart.id, result: 'failure', detail: `resultado desconocido: ${kind}` });
      return { kind: 'unknown', message: UNKNOWN_OUTCOME };
    }
    await deps.store.release(cart.id);
    await deps.audit({ ...who, action: 'compra.pedido.crear', targetType: 'cart', targetId: cart.id, result: 'failure', detail: kind });
    if (error.kind === 'writes_disabled') return { kind: 'writes_disabled' };
    return { kind: 'error', message: error.customerMessage };
  }

  // Dominios nuevos → DonDominio. Si falla, el pedido sigue siendo válido: se avisa en el registro.
  for (const domainId of result.domainIds) {
    try {
      await deps.billing.setDomainRegistrar(domainId, deps.newDomainRegistrar);
    } catch (error) {
      deps.warn?.('compra.registrar_no_fijado', { domainId, kind: isProviderError(error) ? error.kind : 'unknown' });
      await deps.audit({ ...who, action: 'compra.dominio.registrador', targetType: 'domain', targetId: domainId, result: 'failure', detail: isProviderError(error) ? error.kind : 'unknown' });
    }
  }

  let invoice: InvoiceDetail | null = null;
  if (result.invoiceId) invoice = await deps.billing.getInvoice(result.invoiceId).catch(() => null);
  const quote = invoice && isOwnedBy(invoice, buyer.clientId) ? { subtotalCents: invoice.subtotalCents, taxCents: invoice.taxCents, totalCents: invoice.totalCents } : null;
  await deps.store.markOrdered(cart.id, { orderId: result.orderId, invoiceId: result.invoiceId, paymentMethod: input.paymentMethod, quote });
  await deps.audit({
    ...who,
    action: 'compra.pedido.crear',
    targetType: 'order',
    targetId: result.orderId,
    result: 'success',
    after: { invoiceId: result.invoiceId, pids, domains: result.domainIds.length, paymentMethod: input.paymentMethod },
  });
  return { kind: 'ok', orderId: result.orderId, invoiceId: result.invoiceId, paymentMethod: input.paymentMethod };
}

// ─── pago con tarjeta ────────────────────────────────────────────────────────

export interface PaymentDeps {
  billing: Billing;
  payments: PaymentProvider;
  store: CheckoutStore;
  audit: (entry: AuditEntry) => Promise<void>;
}

export type OwnedInvoiceResult = { kind: 'ok'; invoice: InvoiceDetail } | { kind: 'not_found' };

/** Factura del pedido de este carrito, solo si el carrito es de la cuenta y la factura del cliente. */
export async function orderInvoice(deps: Pick<PaymentDeps, 'billing' | 'audit'>, buyer: Buyer, cart: CartRow): Promise<OwnedInvoiceResult> {
  if (cart.accountId !== buyer.accountId || !cart.whmcsInvoiceId) return { kind: 'not_found' };
  const invoice = await deps.billing.getInvoice(cart.whmcsInvoiceId);
  if (!isOwnedBy(invoice, buyer.clientId)) {
    await deps.audit({ accountId: buyer.accountId, whmcsClientId: buyer.clientId, action: 'security.ownership_denied', targetType: 'invoice', targetId: cart.whmcsInvoiceId, result: 'denied' });
    return { kind: 'not_found' };
  }
  return { kind: 'ok', invoice: invoice! };
}

export type StartPaymentResult =
  | { kind: 'ok'; clientSecret: string; paymentIntentId: string; amountCents: number; currency: string }
  | { kind: 'paid' }
  | { kind: 'unavailable' }
  | { kind: 'not_found' };

export async function startCardPayment(deps: PaymentDeps, buyer: Buyer, cart: CartRow): Promise<StartPaymentResult> {
  const owned = await orderInvoice(deps, buyer, cart);
  if (owned.kind !== 'ok') return owned;
  const invoice = owned.invoice;
  if (invoice.status === 'Paid' || invoice.balanceCents <= 0) return { kind: 'paid' };
  if (!deps.payments.configured) return { kind: 'unavailable' };
  try {
    const customer = await deps.payments.ensureCustomer({ clientId: buyer.clientId, email: buyer.email, name: `Cliente ${buyer.clientId}` });
    void customer;
    const intent = await deps.payments.createInvoicePayment({
      invoiceId: invoice.invoiceId,
      clientId: buyer.clientId,
      // El importe sale de WHMCS (lo pendiente de la factura), nunca del navegador.
      amountCents: invoice.balanceCents,
      currency: invoice.currencyCode ?? 'EUR',
      customerEmail: buyer.email,
    });
    return { kind: 'ok', clientSecret: intent.clientSecret, paymentIntentId: intent.paymentIntentId, amountCents: invoice.balanceCents, currency: invoice.currencyCode ?? 'EUR' };
  } catch (error) {
    if (isProviderError(error)) return { kind: 'unavailable' };
    throw error;
  }
}

export type ConfirmPaymentResult =
  | { kind: 'paid' }
  /** Cobrado, pero WHMCS aún no deja apuntarlo (interruptor apagado o sin permiso): lo hace el equipo. */
  | { kind: 'paid_pending_record' }
  | { kind: 'pending' }
  | { kind: 'failed'; message: string }
  | { kind: 'not_found' };

export const PAYMENT_INTENT_ID = /^pi_[A-Za-z0-9_]{3,250}$/;

export async function confirmCardPayment(deps: PaymentDeps, buyer: Buyer, cart: CartRow, rawPaymentIntentId: unknown): Promise<ConfirmPaymentResult> {
  if (typeof rawPaymentIntentId !== 'string' || !PAYMENT_INTENT_ID.test(rawPaymentIntentId)) return { kind: 'failed', message: 'El pago no es válido.' };
  const owned = await orderInvoice(deps, buyer, cart);
  if (owned.kind !== 'ok') return owned;
  const invoice = owned.invoice;
  const who = { accountId: buyer.accountId, whmcsClientId: buyer.clientId };
  if (invoice.status === 'Paid') {
    await deps.store.markPaid(cart.id);
    return { kind: 'paid' };
  }
  const payment = await deps.payments.getPayment(rawPaymentIntentId);
  if (payment.invoiceId !== invoice.invoiceId) {
    await deps.audit({ ...who, action: 'security.ownership_denied', targetType: 'payment', targetId: invoice.invoiceId, result: 'denied', detail: 'el pago es de otra factura' });
    return { kind: 'not_found' };
  }
  if (payment.status === 'processing' || payment.status === 'requires_action' || payment.status === 'requires_confirmation') return { kind: 'pending' };
  if (payment.status !== 'succeeded' || payment.amountCents <= 0) return { kind: 'failed', message: 'El pago no se ha completado. Prueba con otra tarjeta u otra forma de pago.' };
  try {
    await deps.billing.recordInvoicePayment({ invoiceId: invoice.invoiceId, transactionId: payment.paymentIntentId, amountCents: payment.amountCents, gateway: 'stripe' });
  } catch (error) {
    if (isProviderError(error) && (error.kind === 'writes_disabled' || error.kind === 'permission_denied' || error.kind === 'not_configured')) {
      await deps.audit({ ...who, action: 'compra.pago.apuntar', targetType: 'invoice', targetId: invoice.invoiceId, result: 'skipped', detail: `cobrado en la pasarela; ${error.kind}` });
      await deps.store.markPaid(cart.id);
      return { kind: 'paid_pending_record' };
    }
    // ¿Ya estaba apuntado (doble envío)? Se mira la factura antes de dar error.
    const again = await deps.billing.getInvoice(invoice.invoiceId).catch(() => null);
    if (again?.status === 'Paid') {
      await deps.store.markPaid(cart.id);
      return { kind: 'paid' };
    }
    await deps.audit({ ...who, action: 'compra.pago.apuntar', targetType: 'invoice', targetId: invoice.invoiceId, result: 'failure', detail: isProviderError(error) ? error.kind : 'unknown' });
    return { kind: 'paid_pending_record' };
  }
  await deps.store.markPaid(cart.id);
  await deps.audit({ ...who, action: 'compra.pago.apuntar', targetType: 'invoice', targetId: invoice.invoiceId, result: 'success', after: { amountCents: payment.amountCents, gateway: 'stripe' } });
  return { kind: 'paid' };
}
