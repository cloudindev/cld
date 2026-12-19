import { z } from 'zod';
import type { ContactInput, UpdateClientInput } from '../providers/billing/types';
import { isValidSpanishPostcode, isValidSpanishTaxId, toWhmcsPhone } from '../validation/es';
import { isValidIban, normalizeIban } from './iban';
import { compactTaxId, isEuCountry, isValidVatShape, vatBody } from './vat';

/**
 * Entradas de los formularios del área «cuenta» (zod, mensajes en español). Puro: probado en
 * schemas.test.ts. Los formularios mandan texto; aquí se limpia, se valida y se convierte a lo que
 * espera el puerto `Billing`.
 */

const trimmed = (max: number) => z.string().trim().max(max, `Máximo ${max} caracteres.`);
const required = (max: number, message: string) => trimmed(max).min(1, message);

export const COUNTRY_CODES = [
  'ES', 'PT', 'FR', 'DE', 'IT', 'AD', 'AT', 'BE', 'BG', 'CY', 'CZ', 'DK', 'EE', 'FI', 'GR', 'HR', 'HU', 'IE', 'LT', 'LU', 'LV', 'MT', 'NL', 'PL', 'RO', 'SE', 'SI', 'SK',
  'GB', 'CH', 'NO', 'US', 'MX', 'AR', 'CO', 'CL', 'PE', 'EC', 'UY', 'VE', 'MA',
] as const;

const countrySchema = z
  .string()
  .trim()
  .toUpperCase()
  .regex(/^[A-Z]{2}$/, 'Elige un país.');

/** Campos de dirección comunes a los datos de facturación y a los contactos. */
const addressShape = {
  firstName: required(60, 'Escribe el nombre.'),
  lastName: required(80, 'Escribe los apellidos.'),
  companyName: trimmed(120).optional().default(''),
  address1: required(120, 'Escribe la dirección.'),
  address2: trimmed(120).optional().default(''),
  city: required(80, 'Escribe la población.'),
  state: required(80, 'Escribe la provincia.'),
  postcode: required(12, 'Escribe el código postal.'),
  country: countrySchema,
  phone: trimmed(30).optional().default(''),
  taxId: trimmed(30).optional().default(''),
};

type AddressValues = { [K in keyof typeof addressShape]: z.output<(typeof addressShape)[K]> };

/** Reglas que dependen del país: código postal, teléfono y NIF / NIF-IVA. */
function addressRules(v: AddressValues, ctx: z.RefinementCtx, options: { taxIdRequiredInSpain: boolean }): void {
  if (v.country === 'ES' && !isValidSpanishPostcode(v.postcode)) ctx.addIssue({ code: 'custom', path: ['postcode'], message: 'El código postal no es válido (5 cifras).' });
  if (v.country !== 'ES' && !/^[A-Z0-9 -]{2,12}$/i.test(v.postcode)) ctx.addIssue({ code: 'custom', path: ['postcode'], message: 'El código postal no es válido.' });
  if (v.phone && !toWhmcsPhone(v.phone)) ctx.addIssue({ code: 'custom', path: ['phone'], message: 'El teléfono no es válido (9 cifras o con prefijo +).' });
  const tax = compactTaxId(v.taxId);
  if (v.country === 'ES') {
    if (!tax && options.taxIdRequiredInSpain) ctx.addIssue({ code: 'custom', path: ['taxId'], message: 'Escribe el NIF, NIE o CIF: sale en tus facturas.' });
    else if (tax && !isValidSpanishTaxId(vatBody('ES', tax))) ctx.addIssue({ code: 'custom', path: ['taxId'], message: 'El NIF, NIE o CIF no es válido.' });
  } else if (tax && isEuCountry(v.country) && !isValidVatShape(v.country, tax)) {
    ctx.addIssue({ code: 'custom', path: ['taxId'], message: 'El NIF-IVA no tiene el formato de ese país.' });
  } else if (tax && !/^[A-Z0-9]{4,30}$/.test(tax)) {
    ctx.addIssue({ code: 'custom', path: ['taxId'], message: 'El número fiscal no es válido.' });
  }
}

export const billingDetailsSchema = z.object(addressShape).superRefine((v, ctx) => addressRules(v, ctx, { taxIdRequiredInSpain: true }));
export type BillingDetailsForm = z.output<typeof billingDetailsSchema>;

/** Datos de facturación del formulario → `UpdateClient`. El email no se cambia aquí (es el de acceso). */
export function toUpdateClientInput(v: BillingDetailsForm): UpdateClientInput {
  const tax = compactTaxId(v.taxId);
  return {
    firstName: v.firstName,
    lastName: v.lastName,
    companyName: v.companyName || null,
    address1: v.address1,
    address2: v.address2 || null,
    city: v.city,
    state: v.state,
    postcode: v.postcode.toUpperCase(),
    country: v.country,
    phoneNumber: v.phone ? toWhmcsPhone(v.phone) : null,
    taxId: tax ? (v.country === 'ES' ? vatBody('ES', tax) : tax) : null,
  };
}

const prefs = z.preprocess(v => v === 'on' || v === 'true' || v === true, z.boolean());

export const contactSchema = z
  .object({
    ...addressShape,
    email: z.string().trim().toLowerCase().email('Escribe un email válido.').max(150),
    emailGeneral: prefs,
    emailInvoices: prefs,
    emailDomains: prefs,
    emailProducts: prefs,
    emailSupport: prefs,
  })
  .superRefine((v, ctx) => addressRules(v, ctx, { taxIdRequiredInSpain: false }));
export type ContactForm = z.output<typeof contactSchema>;

export function toContactInput(v: ContactForm): ContactInput {
  const tax = compactTaxId(v.taxId);
  return {
    firstName: v.firstName,
    lastName: v.lastName,
    companyName: v.companyName || null,
    email: v.email,
    address1: v.address1,
    address2: v.address2 || null,
    city: v.city,
    state: v.state,
    postcode: v.postcode.toUpperCase(),
    country: v.country,
    phoneNumber: v.phone ? toWhmcsPhone(v.phone) : null,
    taxId: tax || null,
    emails: { general: v.emailGeneral, invoices: v.emailInvoices, domains: v.emailDomains, products: v.emailProducts, support: v.emailSupport },
  };
}

export const bankAccountSchema = z.object({
  accountHolder: required(120, 'Escribe el titular de la cuenta.'),
  iban: z
    .string()
    .transform(normalizeIban)
    .refine(isValidIban, 'El IBAN no es válido. Revisa los dígitos.'),
  bankName: trimmed(80).optional().default(''),
  setDefault: prefs,
  mandate: z.preprocess(v => v === 'on' || v === 'true', z.literal(true, { errorMap: () => ({ message: 'Tienes que aceptar la orden de domiciliación SEPA.' }) })),
});
export type BankAccountForm = z.output<typeof bankAccountSchema>;

/** Filtros de la lista de facturas (`?estado=&anio=&p=`). Lo que no encaje se ignora. */
export const INVOICE_FILTERS = ['todas', 'pendientes', 'pagadas', 'canceladas'] as const;
export type InvoiceFilter = (typeof INVOICE_FILTERS)[number];

export const invoiceQuerySchema = z.object({
  estado: z.enum(INVOICE_FILTERS).catch('todas'),
  anio: z.coerce.number().int().min(2000).max(2100).optional().catch(undefined),
  p: z.coerce.number().int().min(1).max(1000).catch(1),
});

/** Primer error de zod de cada campo. */
export function fieldErrorsOf(error: z.ZodError): Record<string, string> {
  const out: Record<string, string> = {};
  for (const issue of error.issues) {
    const key = String(issue.path[0] ?? '_');
    if (!out[key]) out[key] = issue.message;
  }
  return out;
}

/** FormData → objeto plano de texto (los checkbox ausentes quedan sin clave). */
export function formObject(form: FormData, keys: readonly string[]): Record<string, string> {
  const out: Record<string, string> = {};
  for (const key of keys) {
    const v = form.get(key);
    if (typeof v === 'string') out[key] = v;
  }
  return out;
}

export const BILLING_FIELDS = ['firstName', 'lastName', 'companyName', 'taxId', 'address1', 'address2', 'city', 'state', 'postcode', 'country', 'phone'] as const;
export const CONTACT_FIELDS = [...BILLING_FIELDS, 'email', 'emailGeneral', 'emailInvoices', 'emailDomains', 'emailProducts', 'emailSupport'] as const;
export const BANK_FIELDS = ['accountHolder', 'iban', 'bankName', 'setDefault', 'mandate'] as const;
