'use server';
import { z } from 'zod';
import { requireOwnedInvoice, requireOwnedPayMethod } from '../../guards/ownership';
import { formatMoney } from '../../../lib/panel/format';
import { cuentaDeps, runAction, scopeOf } from '../run';
import { BANK_FIELDS, bankAccountSchema, fieldErrorsOf, formObject } from '../schemas';
import { addBankAccount, applyCreditToInvoice, confirmCardPayment, finishCardSetup, payWithSavedCard, removePayMethod, setDefaultPayMethod, startCardPayment, startCardSetup } from '../services';
import type { ActionState } from '../state';
import { maskIban } from '../iban';
import { actionContextOrNull, SESSION_EXPIRED } from './context';

// Server Actions de facturas (pagar) y formas de pago. Los importes salen SIEMPRE de WHMCS; del navegador
// solo llegan ids (factura, forma de pago, `pi_…`, `seti_…`) y se comprueban contra el cliente de la sesión.

const idField = (form: FormData, key: string) => {
  const v = form.get(key);
  return typeof v === 'string' ? v.slice(0, 20) : null;
};

// ─── pagar facturas ─────────────────────────────────────────────────────────

export type CardPaymentStart = { paymentIntentId: string; clientSecret: string; amountCents: number; currency: string };

export async function startCardPaymentAction(_prev: ActionState<CardPaymentStart>, form: FormData): Promise<ActionState<CardPaymentStart>> {
  const ctx = await actionContextOrNull();
  if (!ctx) return SESSION_EXPIRED;
  const invoiceId = idField(form, 'invoiceId');
  return runAction<CardPaymentStart>(ctx, { action: 'factura.pago.tarjeta.iniciar', targetType: 'invoice', targetId: invoiceId, limit: 'payment' }, async () => {
    await requireOwnedInvoice(ctx, invoiceId);
    const r = await startCardPayment(cuentaDeps(), scopeOf(ctx), invoiceId);
    return { message: 'Escribe los datos de la tarjeta.', data: { paymentIntentId: r.paymentIntentId, clientSecret: r.clientSecret, amountCents: r.amountCents, currency: r.currency }, after: { paymentIntentId: r.paymentIntentId, amountCents: r.amountCents } };
  });
}

export async function confirmCardPaymentAction(_prev: ActionState, form: FormData): Promise<ActionState> {
  const ctx = await actionContextOrNull();
  if (!ctx) return SESSION_EXPIRED;
  const invoiceId = idField(form, 'invoiceId');
  const pi = z.string().max(140).safeParse(form.get('paymentIntentId'));
  if (!pi.success) return { status: 'error', message: 'No encontramos ese pago.' };
  return runAction(ctx, { action: 'factura.pago.tarjeta.confirmar', targetType: 'invoice', targetId: invoiceId, limit: 'payment' }, async () => {
    await requireOwnedInvoice(ctx, invoiceId);
    const r = await confirmCardPayment(cuentaDeps(), scopeOf(ctx), invoiceId, pi.data);
    if (r.kind === 'pending') return { message: 'Tu banco aún está procesando el pago. Te avisaremos por email cuando se confirme.', after: { paymentIntentId: pi.data, status: r.status } };
    return { message: `Pago de ${formatMoney(r.amountCents)} recibido. ¡Gracias!`, after: { paymentIntentId: pi.data, amountCents: r.amountCents, alreadyRecorded: r.alreadyRecorded } };
  });
}

export async function payWithSavedCardAction(_prev: ActionState, form: FormData): Promise<ActionState> {
  const ctx = await actionContextOrNull();
  if (!ctx) return SESSION_EXPIRED;
  const invoiceId = idField(form, 'invoiceId');
  return runAction(ctx, { action: 'factura.pago.guardada', targetType: 'invoice', targetId: invoiceId, limit: 'payment' }, async () => {
    await requireOwnedInvoice(ctx, invoiceId);
    const r = await payWithSavedCard(cuentaDeps(), scopeOf(ctx), invoiceId);
    return { message: r.paid ? `Pagada con tu ${r.label}. ¡Gracias!` : 'Hemos enviado el cobro a tu banco. La factura se marcará como pagada cuando lo confirme.', after: { paid: r.paid } };
  });
}

export async function applyCreditAction(_prev: ActionState, form: FormData): Promise<ActionState> {
  const ctx = await actionContextOrNull();
  if (!ctx) return SESSION_EXPIRED;
  const invoiceId = idField(form, 'invoiceId');
  return runAction(ctx, { action: 'factura.pago.saldo', targetType: 'invoice', targetId: invoiceId, limit: 'payment' }, async () => {
    await requireOwnedInvoice(ctx, invoiceId);
    const r = await applyCreditToInvoice(cuentaDeps(), scopeOf(ctx), invoiceId);
    return { message: r.paid ? `Aplicados ${formatMoney(r.appliedCents)} de tu saldo: la factura está pagada.` : `Aplicados ${formatMoney(r.appliedCents)} de tu saldo. Queda una parte pendiente.`, after: r };
  });
}

// ─── formas de pago ─────────────────────────────────────────────────────────

export type CardSetupStart = { setupIntentId: string; clientSecret: string; publishableKey: string | null };

export async function startCardSetupAction(_prev: ActionState<CardSetupStart>): Promise<ActionState<CardSetupStart>> {
  const ctx = await actionContextOrNull();
  if (!ctx) return SESSION_EXPIRED;
  return runAction<CardSetupStart>(ctx, { action: 'cuenta.formapago.tarjeta.iniciar', targetType: 'paymethod', sensitive: true, limit: 'sensitive' }, async () => {
    const r = await startCardSetup(cuentaDeps(), scopeOf(ctx));
    return { message: 'Escribe los datos de la tarjeta.', data: r, after: { setupIntentId: r.setupIntentId } };
  });
}

export async function finishCardSetupAction(_prev: ActionState, form: FormData): Promise<ActionState> {
  const ctx = await actionContextOrNull();
  if (!ctx) return SESSION_EXPIRED;
  const seti = z.string().max(140).safeParse(form.get('setupIntentId'));
  if (!seti.success) return { status: 'error', message: 'No encontramos esa tarjeta.' };
  const setDefault = form.get('setDefault') === 'on' || form.get('setDefault') === 'true';
  return runAction(ctx, { action: 'cuenta.formapago.tarjeta.anadir', targetType: 'paymethod', sensitive: true, limit: 'sensitive' }, async () => {
    const r = await finishCardSetup(cuentaDeps(), scopeOf(ctx), seti.data, setDefault);
    return { message: `${r.label} guardada.`, after: { label: r.label, setDefault }, targetId: r.payMethodId };
  });
}

export async function addBankAccountAction(_prev: ActionState, form: FormData): Promise<ActionState> {
  const ctx = await actionContextOrNull();
  if (!ctx) return SESSION_EXPIRED;
  const parsed = bankAccountSchema.safeParse(formObject(form, BANK_FIELDS));
  if (!parsed.success) return { status: 'error', message: 'Revisa los campos marcados.', fieldErrors: fieldErrorsOf(parsed.error) };
  return runAction(ctx, { action: 'cuenta.formapago.cuenta.anadir', targetType: 'paymethod', sensitive: true, limit: 'sensitive' }, async () => {
    const r = await addBankAccount(cuentaDeps(), scopeOf(ctx), parsed.data);
    // En la auditoría, el IBAN enmascarado: nunca entero.
    return { message: `Cuenta ${maskIban(parsed.data.iban)} guardada para domiciliar tus facturas.`, after: { iban: maskIban(parsed.data.iban), setDefault: parsed.data.setDefault }, targetId: r.payMethodId };
  });
}

export async function setDefaultPayMethodAction(_prev: ActionState, form: FormData): Promise<ActionState> {
  const ctx = await actionContextOrNull();
  if (!ctx) return SESSION_EXPIRED;
  const id = idField(form, 'payMethodId');
  return runAction(ctx, { action: 'cuenta.formapago.predeterminada', targetType: 'paymethod', targetId: id, sensitive: true, limit: 'sensitive' }, async () => {
    await requireOwnedPayMethod(ctx, id);
    const p = await setDefaultPayMethod(cuentaDeps(), scopeOf(ctx), id);
    return { message: 'Forma de pago predeterminada cambiada.', after: { payMethodId: p.payMethodId, lastFour: p.lastFour } };
  });
}

export async function removePayMethodAction(_prev: ActionState, form: FormData): Promise<ActionState> {
  const ctx = await actionContextOrNull();
  if (!ctx) return SESSION_EXPIRED;
  const id = idField(form, 'payMethodId');
  if (form.get('confirm') !== 'yes') return { status: 'error', message: 'Confirma que quieres eliminar la forma de pago.' };
  return runAction(ctx, { action: 'cuenta.formapago.borrar', targetType: 'paymethod', targetId: id, sensitive: true, limit: 'sensitive' }, async () => {
    await requireOwnedPayMethod(ctx, id);
    const p = await removePayMethod(cuentaDeps(), scopeOf(ctx), id);
    return { message: 'Forma de pago eliminada.', before: { payMethodId: p.payMethodId, type: p.type, lastFour: p.lastFour, isDefault: p.isDefault } };
  });
}
