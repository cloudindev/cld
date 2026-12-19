import { beforeEach, describe, expect, it } from 'vitest';
import { MockBilling } from '../providers/billing/mock';
import { MockPayments } from '../providers/payment/mock';
import { NotOwnedError } from '../guards/ownership-core';
import { isProviderError } from '../providers/errors';
import {
  addBankAccount,
  applyCreditToInvoice,
  confirmCardPayment,
  CuentaError,
  deleteOwnedContact,
  finishCardSetup,
  payWithSavedCard,
  removePayMethod,
  setDefaultPayMethod,
  startCardPayment,
  startCardSetup,
  updateOwnedContact,
  type CuentaDeps,
} from './services';

const DEMO = { clientId: 9001, email: 'demo@cloudin.test' };
const OTHER = { clientId: 9002, email: 'otro@cloudin.test' };

let deps: CuentaDeps;
let billing: MockBilling;
let payments: MockPayments;

async function unpaidOf(clientId: number) {
  return (await billing.listInvoices(clientId, { status: 'Unpaid' })).invoices;
}

beforeEach(() => {
  billing = new MockBilling({ now: () => new Date('2026-12-19T10:00:00Z') });
  payments = new MockPayments();
  deps = { billing, payments, now: () => new Date('2026-12-19T10:00:00Z') };
});

describe('pagar con tarjeta nueva (Stripe)', () => {
  it('el importe sale de WHMCS y el pago se anota una sola vez', async () => {
    const target = (await unpaidOf(9001))[0]!;
    const started = await startCardPayment(deps, DEMO, String(target.invoiceId));
    expect(started.amountCents).toBe(target.balanceCents);
    const first = await confirmCardPayment(deps, DEMO, target.invoiceId, started.paymentIntentId);
    expect(first).toEqual({ kind: 'recorded', amountCents: target.balanceCents, alreadyRecorded: false });
    const again = await confirmCardPayment(deps, DEMO, target.invoiceId, started.paymentIntentId);
    expect(again).toMatchObject({ kind: 'recorded', alreadyRecorded: true });
    const after = await billing.getInvoice(target.invoiceId);
    expect(after?.status).toBe('Paid');
    expect(after?.transactions.filter(t => t.transactionId === started.paymentIntentId)).toHaveLength(1);
  });

  it('otro cliente no puede pagar ni ver la factura ajena', async () => {
    const foreign = (await billing.listInvoices(9002)).invoices[0]!;
    await expect(startCardPayment(deps, DEMO, foreign.invoiceId)).rejects.toBeInstanceOf(NotOwnedError);
    const own = (await unpaidOf(9001))[0]!;
    await expect(startCardPayment(deps, OTHER, own.invoiceId)).rejects.toBeInstanceOf(NotOwnedError);
    await expect(startCardPayment(deps, DEMO, 'abc')).rejects.toBeInstanceOf(NotOwnedError);
  });

  it('un PaymentIntent de otra factura no paga esta', async () => {
    const [a, b] = await unpaidOf(9001);
    const started = await startCardPayment(deps, DEMO, a!.invoiceId);
    await expect(confirmCardPayment(deps, DEMO, b!.invoiceId, started.paymentIntentId)).rejects.toBeInstanceOf(NotOwnedError);
    expect((await billing.getInvoice(b!.invoiceId))?.status).toBe('Unpaid');
  });

  it('con las escrituras de WHMCS apagadas no se llega a cobrar', async () => {
    const off = new MockBilling({ writeEnabled: false });
    const target = (await off.listInvoices(9001, { status: 'Unpaid' })).invoices[0]!;
    const error = await startCardPayment({ billing: off, payments }, DEMO, target.invoiceId).catch((e: unknown) => e);
    expect(isProviderError(error) && error.kind).toBe('writes_disabled');
  });

  it('una factura pagada no se vuelve a cobrar', async () => {
    const paid = (await billing.listInvoices(9001, { status: 'Paid' })).invoices[0]!;
    await expect(startCardPayment(deps, DEMO, paid.invoiceId)).rejects.toBeInstanceOf(CuentaError);
  });
});

describe('tarjeta guardada y saldo', () => {
  it('cobra con la tarjeta predeterminada', async () => {
    const target = (await unpaidOf(9001))[0]!;
    const r = await payWithSavedCard(deps, DEMO, target.invoiceId);
    expect(r.paid).toBe(true);
    expect(r.label).toContain('4242');
  });
  it('sin tarjeta predeterminada lo dice', async () => {
    await billing.updatePayMethod(9001, 302, { setDefault: true });
    const target = (await unpaidOf(9001))[0]!;
    await expect(payWithSavedCard(deps, DEMO, target.invoiceId)).rejects.toBeInstanceOf(CuentaError);
  });
  it('aplica el saldo que alcanza', async () => {
    const target = (await unpaidOf(9001))[0]!;
    const r = await applyCreditToInvoice(deps, DEMO, target.invoiceId);
    expect(r.appliedCents).toBe(Math.min(1500, target.balanceCents));
    expect((await billing.getClientDetails(9001)).creditCents).toBe(1500 - r.appliedCents);
    await expect(applyCreditToInvoice(deps, OTHER, target.invoiceId)).rejects.toBeInstanceOf(NotOwnedError);
  });
});

describe('formas de pago', () => {
  it('guarda la tarjeta con el token de Stripe, nunca un número', async () => {
    const setup = await startCardSetup(deps, DEMO);
    const r = await finishCardSetup(deps, DEMO, setup.setupIntentId, true);
    const saved = (await billing.listPayMethods(9001)).find(p => p.payMethodId === r.payMethodId)!;
    expect(saved).toMatchObject({ type: 'remote_card', gateway: 'stripe', isDefault: true });
    expect(r.label).toMatch(/Visa ···· 4242/);
  });
  it('el SetupIntent de otro cliente no vale', async () => {
    const theirs = await startCardSetup(deps, OTHER);
    await expect(finishCardSetup(deps, DEMO, theirs.setupIntentId, false)).rejects.toBeInstanceOf(NotOwnedError);
    expect((await billing.listPayMethods(9001)).map(p => p.payMethodId)).toEqual([301, 302]);
  });
  it('cuenta bancaria: en la respuesta solo los 4 últimos dígitos', async () => {
    const r = await addBankAccount(deps, DEMO, { accountHolder: 'Panadería Demo', iban: 'ES9121000418450200051332', bankName: '', setDefault: false, mandate: true });
    expect(r.lastFour).toBe('1332');
    const saved = (await billing.listPayMethods(9001)).find(p => p.payMethodId === r.payMethodId)!;
    expect(JSON.stringify(saved)).not.toContain('2100041845');
  });
  it('predeterminada y borrar: solo las propias', async () => {
    await setDefaultPayMethod(deps, DEMO, '302');
    expect((await billing.listPayMethods(9001)).find(p => p.isDefault)?.payMethodId).toBe(302);
    await expect(setDefaultPayMethod(deps, DEMO, 303)).rejects.toBeInstanceOf(NotOwnedError);
    await expect(removePayMethod(deps, DEMO, 303)).rejects.toBeInstanceOf(NotOwnedError);
    expect((await billing.listPayMethods(9002)).map(p => p.payMethodId)).toEqual([303]);
    await removePayMethod(deps, DEMO, 301);
    expect((await billing.listPayMethods(9001)).map(p => p.payMethodId)).toEqual([302]);
  });
});

describe('contactos', () => {
  it('otro cliente no puede cambiar ni borrar un contacto ajeno', async () => {
    const input = { firstName: 'X', lastName: 'Y', companyName: null, email: 'x@cloudin.test', address1: 'a', address2: null, city: 'c', state: 's', postcode: '33001', country: 'ES', phoneNumber: null, taxId: null };
    await expect(updateOwnedContact(deps, OTHER, 401, input)).rejects.toBeInstanceOf(NotOwnedError);
    await expect(deleteOwnedContact(deps, OTHER, 401)).rejects.toBeInstanceOf(NotOwnedError);
    expect(await billing.listContacts(9001)).toHaveLength(1);
    await updateOwnedContact(deps, DEMO, 401, input);
    expect((await billing.listContacts(9001))[0]?.firstName).toBe('X');
    await deleteOwnedContact(deps, DEMO, '401');
    expect(await billing.listContacts(9001)).toHaveLength(0);
  });
});
