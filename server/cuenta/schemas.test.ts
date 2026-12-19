import { describe, expect, it } from 'vitest';
import { bankAccountSchema, billingDetailsSchema, contactSchema, fieldErrorsOf, invoiceQuerySchema, toContactInput, toUpdateClientInput } from './schemas';

const ok = { firstName: ' Lucía ', lastName: 'Martín Demo', companyName: '', taxId: 'es 12345678-z', address1: 'Calle Inventada 12', address2: '', city: 'Oviedo', state: 'Asturias', postcode: '33001', country: 'es', phone: '600 000 001' };

describe('datos de facturación', () => {
  it('limpia y convierte al formato de WHMCS', () => {
    const r = billingDetailsSchema.safeParse(ok);
    expect(r.success).toBe(true);
    if (!r.success) return;
    const input = toUpdateClientInput(r.data);
    expect(input).toMatchObject({ firstName: 'Lucía', country: 'ES', taxId: '12345678Z', phoneNumber: '+34.600000001', companyName: null, address2: null });
    expect(input).not.toHaveProperty('email');
  });
  it('en España el NIF es obligatorio y válido; el CP también', () => {
    const r = billingDetailsSchema.safeParse({ ...ok, taxId: '', postcode: '99001', phone: '12' });
    expect(r.success).toBe(false);
    if (r.success) return;
    const e = fieldErrorsOf(r.error);
    expect(e.taxId).toMatch(/NIF/);
    expect(e.postcode).toBeDefined();
    expect(e.phone).toBeDefined();
    expect(billingDetailsSchema.safeParse({ ...ok, taxId: '12345678A' }).success).toBe(false);
  });
  it('fuera de España: NIF-IVA con la forma del país (UE) o libre (resto)', () => {
    expect(billingDetailsSchema.safeParse({ ...ok, country: 'FR', postcode: '75001', taxId: 'FR12345678901' }).success).toBe(true);
    expect(billingDetailsSchema.safeParse({ ...ok, country: 'FR', postcode: '75001', taxId: 'FR123' }).success).toBe(false);
    expect(billingDetailsSchema.safeParse({ ...ok, country: 'FR', postcode: '75001', taxId: '' }).success).toBe(true);
    expect(billingDetailsSchema.safeParse({ ...ok, country: 'MX', postcode: '01000', taxId: 'XAXX010101000' }).success).toBe(true);
  });
  it('campos obligatorios y longitudes', () => {
    const r = billingDetailsSchema.safeParse({ ...ok, firstName: '   ', city: 'x'.repeat(81) });
    expect(r.success).toBe(false);
    if (!r.success) expect(Object.keys(fieldErrorsOf(r.error))).toEqual(expect.arrayContaining(['firstName', 'city']));
  });
});

describe('contactos', () => {
  it('preferencias de email desde casillas', () => {
    const r = contactSchema.safeParse({ ...ok, taxId: '', email: 'GESTORIA@cloudin.test', emailInvoices: 'on' });
    expect(r.success).toBe(true);
    if (!r.success) return;
    const c = toContactInput(r.data);
    expect(c.email).toBe('gestoria@cloudin.test');
    expect(c.emails).toEqual({ general: false, invoices: true, domains: false, products: false, support: false });
  });
  it('email obligatorio', () => {
    expect(contactSchema.safeParse({ ...ok, email: 'no-es-email' }).success).toBe(false);
  });
});

describe('cuenta bancaria', () => {
  it('IBAN válido y orden SEPA aceptada', () => {
    const r = bankAccountSchema.safeParse({ accountHolder: 'Panadería Demo', iban: 'es91 2100 0418 4502 0005 1332', mandate: 'on' });
    expect(r.success).toBe(true);
    if (r.success) expect(r.data.iban).toBe('ES9121000418450200051332');
  });
  it('IBAN mal o sin orden SEPA', () => {
    const bad = bankAccountSchema.safeParse({ accountHolder: 'X', iban: 'ES00 2100 0418 4502 0005 1332', mandate: 'on' });
    expect(bad.success).toBe(false);
    const noMandate = bankAccountSchema.safeParse({ accountHolder: 'X', iban: 'ES91 2100 0418 4502 0005 1332' });
    expect(noMandate.success).toBe(false);
    if (!noMandate.success) expect(fieldErrorsOf(noMandate.error).mandate).toMatch(/SEPA/);
  });
});

describe('filtros de facturas', () => {
  it('ignora lo que no encaja', () => {
    expect(invoiceQuerySchema.parse({ estado: 'hackeo', anio: 'x', p: '-3' })).toEqual({ estado: 'todas', anio: undefined, p: 1 });
    expect(invoiceQuerySchema.parse({ estado: 'pendientes', anio: '2026', p: '2' })).toEqual({ estado: 'pendientes', anio: 2026, p: 2 });
  });
});
