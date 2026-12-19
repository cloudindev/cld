import { notConfigured, ProviderError, writesDisabled } from '../providers/errors';
import type { Billing, Contact, ContactInput, InvoiceDetail, PayMethod } from '../providers/billing/types';
import type { PaymentProvider } from '../providers/payment/types';
import { isOwnedBy, NotOwnedError, parseId, pickOwned } from '../guards/ownership-core';
import { hasTransaction, isOpenInvoice, payMethodLabel, whmcsDateTime } from './invoices';
import type { BankAccountForm } from './schemas';

/**
 * Operaciones del área «cuenta» (facturas, formas de pago, contactos) sobre los puertos `Billing` y
 * `PaymentProvider`. Sin E/S propia: los proveedores llegan por parámetro (en el panel, los del registro;
 * en las pruebas, los simulados), así se prueba con el simulado que un cliente no toca lo de otro.
 *
 * DEFENSA EN PROFUNDIDAD: las Server Actions ya pasan por los guardas de `server/guards/ownership.ts`
 * (que auditan el intento); aun así, cada operación vuelve a comprobar aquí que el recurso es del cliente
 * del contexto antes de llamar al proveedor, y lanza `NotOwnedError` si no.
 */

export interface CuentaDeps {
  billing: Billing;
  payments: PaymentProvider;
  now?: () => Date;
}

/** Cliente de la sesión: SIEMPRE del contexto del panel, nunca de un formulario. */
export interface ClientScope {
  clientId: number;
  email: string;
  name?: string;
}

/** Error de negocio con un texto ya pensado para el cliente. */
export class CuentaError extends Error {
  constructor(readonly customerMessage: string) {
    super(customerMessage);
    this.name = 'CuentaError';
  }
}

// ─── facturas ───────────────────────────────────────────────────────────────

export async function ownedInvoice(deps: CuentaDeps, scope: ClientScope, rawId: unknown): Promise<InvoiceDetail> {
  const id = parseId(rawId);
  if (id === null) throw new NotOwnedError('invoice', rawId);
  const invoice = await deps.billing.getInvoice(id);
  if (!invoice || !isOwnedBy(invoice, scope.clientId)) throw new NotOwnedError('invoice', id);
  return invoice;
}

function assertPayable(invoice: InvoiceDetail): void {
  if (!isOpenInvoice(invoice) || invoice.balanceCents <= 0) throw new CuentaError('Esta factura no tiene nada pendiente de pago.');
}

/**
 * Pago con tarjeta nueva (Stripe Elements). El importe es el pendiente que dice WHMCS. Antes de cobrar se
 * comprueba que el pago se podrá anotar en WHMCS (interruptor de escritura): nunca se cobra algo que
 * luego no se puede registrar.
 */
export async function startCardPayment(deps: CuentaDeps, scope: ClientScope, rawInvoiceId: unknown): Promise<{ invoiceId: number; paymentIntentId: string; clientSecret: string; amountCents: number; currency: string }> {
  const invoice = await ownedInvoice(deps, scope, rawInvoiceId);
  assertPayable(invoice);
  if (!deps.payments.configured) throw notConfigured('stripe', 'payment_intents.create', 'falta STRIPE_SECRET_KEY');
  if (!deps.billing.writeEnabled) throw writesDisabled('whmcs', 'AddInvoicePayment');
  const currency = invoice.currencyCode ?? 'EUR';
  const pi = await deps.payments.createInvoicePayment({ invoiceId: invoice.invoiceId, clientId: scope.clientId, amountCents: invoice.balanceCents, currency, customerEmail: scope.email });
  return { invoiceId: invoice.invoiceId, paymentIntentId: pi.paymentIntentId, clientSecret: pi.clientSecret, amountCents: invoice.balanceCents, currency };
}

export type CardPaymentOutcome =
  | { kind: 'recorded'; amountCents: number; alreadyRecorded: boolean }
  | { kind: 'pending'; status: string };

/**
 * Tras confirmar en el navegador: se lee el PaymentIntent EN STRIPE (no se cree al navegador), se exige que
 * sea de esta factura y que esté cobrado, y se anota en WHMCS una sola vez (si la factura ya tiene esa
 * transacción, no se repite).
 */
export async function confirmCardPayment(deps: CuentaDeps, scope: ClientScope, rawInvoiceId: unknown, paymentIntentId: string): Promise<CardPaymentOutcome> {
  const invoice = await ownedInvoice(deps, scope, rawInvoiceId);
  if (!/^pi_[A-Za-z0-9_]{6,120}$/.test(paymentIntentId)) throw new NotOwnedError('payment', 'id-no-valido');
  const payment = await deps.payments.getPayment(paymentIntentId);
  if (payment.invoiceId !== invoice.invoiceId) throw new NotOwnedError('payment', paymentIntentId);
  if (payment.status !== 'succeeded') return { kind: 'pending', status: payment.status };
  if (hasTransaction(invoice, paymentIntentId)) return { kind: 'recorded', amountCents: payment.amountCents, alreadyRecorded: true };
  await deps.billing.addInvoicePayment({
    invoiceId: invoice.invoiceId,
    transactionId: paymentIntentId,
    gateway: 'stripe',
    amountCents: payment.amountCents,
    date: whmcsDateTime((deps.now ?? (() => new Date()))()),
  });
  return { kind: 'recorded', amountCents: payment.amountCents, alreadyRecorded: false };
}

/** Cobro con la tarjeta guardada predeterminada (WHMCS `CapturePayment`). */
export async function payWithSavedCard(deps: CuentaDeps, scope: ClientScope, rawInvoiceId: unknown): Promise<{ paid: boolean; label: string }> {
  const invoice = await ownedInvoice(deps, scope, rawInvoiceId);
  assertPayable(invoice);
  const card = (await deps.billing.listPayMethods(scope.clientId)).find(p => p.clientId === scope.clientId && p.isDefault && (p.type === 'card' || p.type === 'remote_card'));
  if (!card) throw new CuentaError('No tienes una tarjeta predeterminada guardada. Añádela en Formas de pago o paga con otra opción.');
  try {
    await deps.billing.capturePayment(invoice.invoiceId);
  } catch (error) {
    // «Payment Attempt Failed»: el banco rechazó el cobro. Es un dato para el cliente, no una avería.
    if (error instanceof ProviderError && error.kind === 'api_error') throw new CuentaError('El banco ha rechazado el cobro en tu tarjeta guardada. Prueba con otra tarjeta o por transferencia.');
    throw error;
  }
  const after = await deps.billing.getInvoice(invoice.invoiceId);
  return { paid: !!after && !isOpenInvoice(after), label: payMethodLabel(card) };
}

/** Aplica el saldo a favor (lo que alcance) a la factura. */
export async function applyCreditToInvoice(deps: CuentaDeps, scope: ClientScope, rawInvoiceId: unknown): Promise<{ appliedCents: number; paid: boolean }> {
  const invoice = await ownedInvoice(deps, scope, rawInvoiceId);
  assertPayable(invoice);
  const client = await deps.billing.getClientDetails(scope.clientId);
  const amount = Math.min(client.creditCents, invoice.balanceCents);
  if (amount <= 0) throw new CuentaError('No tienes saldo a favor para aplicar.');
  await deps.billing.applyCredit(invoice.invoiceId, amount);
  return { appliedCents: amount, paid: amount >= invoice.balanceCents };
}

// ─── formas de pago ─────────────────────────────────────────────────────────

export async function ownedPayMethod(deps: CuentaDeps, scope: ClientScope, rawId: unknown): Promise<PayMethod> {
  const id = parseId(rawId);
  if (id === null) throw new NotOwnedError('paymethod', rawId);
  const p = pickOwned(await deps.billing.listPayMethods(scope.clientId), id, scope.clientId, x => x.payMethodId, x => x.clientId);
  if (!p) throw new NotOwnedError('paymethod', id);
  return p;
}

/** Empieza a guardar una tarjeta: SetupIntent del cliente de Stripe de ESTE cliente de WHMCS. */
export async function startCardSetup(deps: CuentaDeps, scope: ClientScope): Promise<{ setupIntentId: string; clientSecret: string; publishableKey: string | null }> {
  if (!deps.payments.configured) throw notConfigured('stripe', 'setup_intents.create', 'falta STRIPE_SECRET_KEY');
  if (!deps.billing.writeEnabled) throw writesDisabled('whmcs', 'AddPayMethod');
  const { customerId } = await deps.payments.ensureCustomer({ clientId: scope.clientId, email: scope.email, name: scope.name ?? '' });
  return deps.payments.createSetupIntent(customerId);
}

/**
 * Termina de guardar la tarjeta: el SetupIntent tiene que ser del cliente de Stripe de este cliente y estar
 * confirmado. En WHMCS se guarda como `RemoteCreditCard` de la pasarela `stripe` con el token en el formato
 * del módulo de Stripe de WHMCS (`{"customer":"cus_…","method":"pm_…"}`): nunca un número de tarjeta.
 */
export async function finishCardSetup(deps: CuentaDeps, scope: ClientScope, setupIntentId: string, setDefault: boolean): Promise<{ payMethodId: number; label: string }> {
  if (!/^seti_[A-Za-z0-9_]{6,120}$/.test(setupIntentId)) throw new NotOwnedError('setupintent', 'id-no-valido');
  const { customerId } = await deps.payments.ensureCustomer({ clientId: scope.clientId, email: scope.email, name: scope.name ?? '' });
  const setup = await deps.payments.getSetupIntent(setupIntentId);
  if (setup.customerId !== customerId) throw new NotOwnedError('setupintent', setupIntentId);
  if (setup.status !== 'succeeded' || !setup.paymentMethodId) throw new CuentaError('La tarjeta no se ha confirmado. Vuelve a intentarlo.');
  const card = await deps.payments.describePaymentMethod(setup.paymentMethodId);
  const brand = card.brand ? card.brand.charAt(0).toUpperCase() + card.brand.slice(1) : 'Tarjeta';
  const label = `${brand} ···· ${card.lastFour ?? '????'}`;
  const { payMethodId } = await deps.billing.addPayMethod(scope.clientId, {
    type: 'remote_card',
    gateway: 'stripe',
    remoteToken: JSON.stringify({ customer: customerId, method: setup.paymentMethodId }),
    description: label,
    setDefault,
  });
  return { payMethodId, label };
}

/** Cuenta bancaria para domiciliación SEPA. El IBAN completo va directo a WHMCS; no se guarda aquí. */
export async function addBankAccount(deps: CuentaDeps, scope: ClientScope, form: BankAccountForm): Promise<{ payMethodId: number; lastFour: string }> {
  const { payMethodId } = await deps.billing.addPayMethod(scope.clientId, {
    type: 'bank_account',
    accountHolder: form.accountHolder,
    bankName: form.bankName || 'Cuenta bancaria',
    iban: form.iban,
    description: form.accountHolder,
    setDefault: form.setDefault,
  });
  return { payMethodId, lastFour: form.iban.slice(-4) };
}

export async function setDefaultPayMethod(deps: CuentaDeps, scope: ClientScope, rawId: unknown): Promise<PayMethod> {
  const p = await ownedPayMethod(deps, scope, rawId);
  await deps.billing.updatePayMethod(scope.clientId, p.payMethodId, { setDefault: true });
  return p;
}

export async function removePayMethod(deps: CuentaDeps, scope: ClientScope, rawId: unknown): Promise<PayMethod> {
  const p = await ownedPayMethod(deps, scope, rawId);
  await deps.billing.deletePayMethod(scope.clientId, p.payMethodId);
  return p;
}

// ─── contactos ──────────────────────────────────────────────────────────────

export async function ownedContact(deps: CuentaDeps, scope: ClientScope, rawId: unknown): Promise<Contact> {
  const id = parseId(rawId);
  if (id === null) throw new NotOwnedError('contact', rawId);
  const c = pickOwned(await deps.billing.listContacts(scope.clientId), id, scope.clientId, x => x.contactId, x => x.clientId);
  if (!c) throw new NotOwnedError('contact', id);
  return c;
}

export async function updateOwnedContact(deps: CuentaDeps, scope: ClientScope, rawId: unknown, input: ContactInput): Promise<{ before: Contact }> {
  const before = await ownedContact(deps, scope, rawId);
  await deps.billing.updateContact(before.contactId, input);
  return { before };
}

export async function deleteOwnedContact(deps: CuentaDeps, scope: ClientScope, rawId: unknown): Promise<Contact> {
  const c = await ownedContact(deps, scope, rawId);
  await deps.billing.deleteContact(c.contactId);
  return c;
}
