'use server';
import { z } from 'zod';
import { billing } from '../../providers';
import { requireOwnedContact } from '../../guards/ownership';
import { enforceRateLimit } from '../../security/limits';
import { RateLimitedError } from '../../security/rate-limit';
import { cuentaDeps, runAction, scopeOf, viesChecker } from '../run';
import { BILLING_FIELDS, billingDetailsSchema, CONTACT_FIELDS, contactSchema, fieldErrorsOf, formObject, toContactInput, toUpdateClientInput } from '../schemas';
import { CuentaError, deleteOwnedContact, updateOwnedContact } from '../services';
import type { ActionState } from '../state';
import { compactTaxId, isEuCountry } from '../vat';
import { actionContextOrNull, SESSION_EXPIRED } from './context';

// Server Actions de Mi cuenta: datos de facturación (UpdateClient + VIES) y contactos (Add/Update/DeleteContact).
// Next comprueba el origen de cada Server Action (CSRF). Todas son sensibles: confirmación reciente, límite
// de uso y auditoría (server/cuenta/run.ts).

export type ViesView = { status: 'valid' | 'invalid' | 'unavailable' | 'bad_shape'; queried: string; name: string | null };

/** Guarda los datos de facturación en WHMCS. Para un NIF-IVA europeo de fuera de España se consulta VIES. */
export async function updateBillingDetailsAction(_prev: ActionState<ViesView | null>, form: FormData): Promise<ActionState<ViesView | null>> {
  const ctx = await actionContextOrNull();
  if (!ctx) return SESSION_EXPIRED;
  const parsed = billingDetailsSchema.safeParse(formObject(form, BILLING_FIELDS));
  if (!parsed.success) return { status: 'error', message: 'Revisa los campos marcados.', fieldErrors: fieldErrorsOf(parsed.error) };
  const v = parsed.data;
  return runAction<ViesView | null>(ctx, { action: 'cuenta.datos.actualizar', targetType: 'account', targetId: ctx.clientId, sensitive: true, limit: 'sensitive' }, async () => {
    let vies: ViesView | null = null;
    const tax = compactTaxId(v.taxId);
    // VIES solo decide para NIF-IVA de otros países de la UE: un «no existe» bloquea; si VIES no responde, se guarda igual.
    if (tax && v.country !== 'ES' && isEuCountry(v.country)) {
      const r = await viesChecker()(v.country, tax);
      vies = { status: r.status, queried: r.queried, name: r.name };
      if (r.status === 'invalid') throw new CuentaError('VIES dice que ese NIF-IVA no existe. Revísalo o déjalo en blanco.');
    }
    const before = await billing().getClientDetails(ctx.clientId);
    const input = toUpdateClientInput(v);
    await billing().updateClient(ctx.clientId, input);
    const message = vies?.status === 'unavailable' ? 'Datos guardados. VIES no responde ahora: comprobaremos el NIF-IVA más tarde.' : 'Datos de facturación guardados.';
    return { message, data: vies, before: pickAddress(before), after: input };
  });
}

/** Consulta VIES sin guardar (botón «Comprobar en VIES»). */
export async function checkViesAction(_prev: ActionState<ViesView>, form: FormData): Promise<ActionState<ViesView>> {
  const ctx = await actionContextOrNull();
  if (!ctx) return SESSION_EXPIRED;
  const parsed = z.object({ country: z.string().trim().toUpperCase().regex(/^[A-Z]{2}$/), taxId: z.string().trim().min(3).max(30) }).safeParse({ country: form.get('country'), taxId: form.get('taxId') });
  if (!parsed.success) return { status: 'error', message: 'Escribe el NIF-IVA y el país.' };
  if (!isEuCountry(parsed.data.country)) return { status: 'error', message: 'VIES solo comprueba números de países de la Unión Europea.' };
  try {
    await enforceRateLimit('vies', ctx.accountId);
  } catch (error) {
    if (error instanceof RateLimitedError) return { status: 'error', message: error.customerMessage };
    throw error;
  }
  const r = await viesChecker()(parsed.data.country, parsed.data.taxId);
  const data: ViesView = { status: r.status, queried: r.queried, name: r.name };
  const message = {
    valid: 'VIES confirma que el NIF-IVA es válido.',
    invalid: 'VIES dice que ese NIF-IVA no existe.',
    unavailable: 'VIES no responde ahora mismo. Inténtalo en unos minutos.',
    bad_shape: 'El número no tiene el formato de ese país.',
  }[r.status];
  return r.status === 'valid' ? { status: 'ok', message, data } : { status: 'error', message };
}

function pickAddress(c: { firstName: string; lastName: string; companyName: string | null; address1: string; address2: string | null; city: string; state: string; postcode: string; country: string; phoneNumber: string | null; taxId: string | null }) {
  return { firstName: c.firstName, lastName: c.lastName, companyName: c.companyName, address1: c.address1, address2: c.address2, city: c.city, state: c.state, postcode: c.postcode, country: c.country, phoneNumber: c.phoneNumber, taxId: c.taxId };
}

// ─── contactos ──────────────────────────────────────────────────────────────

export async function saveContactAction(_prev: ActionState<{ contactId: number }>, form: FormData): Promise<ActionState<{ contactId: number }>> {
  const ctx = await actionContextOrNull();
  if (!ctx) return SESSION_EXPIRED;
  const rawId = form.get('contactId');
  const parsed = contactSchema.safeParse(formObject(form, CONTACT_FIELDS));
  if (!parsed.success) return { status: 'error', message: 'Revisa los campos marcados.', fieldErrors: fieldErrorsOf(parsed.error) };
  const input = toContactInput(parsed.data);
  if (typeof rawId === 'string' && rawId !== '') {
    return runAction(ctx, { action: 'cuenta.contacto.actualizar', targetType: 'contact', targetId: rawId.slice(0, 20), sensitive: true, limit: 'sensitive' }, async () => {
      await requireOwnedContact(ctx, rawId);
      const { before } = await updateOwnedContact(cuentaDeps(), scopeOf(ctx), rawId, input);
      return { message: 'Contacto guardado.', data: { contactId: before.contactId }, before, after: input };
    });
  }
  const created = await runAction(ctx, { action: 'cuenta.contacto.crear', targetType: 'contact', sensitive: true, limit: 'sensitive' }, async () => {
    const { contactId } = await billing().addContact(ctx.clientId, input);
    return { message: 'Contacto creado.', data: { contactId }, after: input, targetId: contactId };
  });
  return created;
}

export async function deleteContactAction(_prev: ActionState, form: FormData): Promise<ActionState> {
  const ctx = await actionContextOrNull();
  if (!ctx) return SESSION_EXPIRED;
  const rawId = form.get('contactId');
  if (form.get('confirm') !== 'yes') return { status: 'error', message: 'Confirma que quieres borrar el contacto.' };
  const r = await runAction(ctx, { action: 'cuenta.contacto.borrar', targetType: 'contact', targetId: typeof rawId === 'string' ? rawId.slice(0, 20) : null, sensitive: true, limit: 'sensitive' }, async () => {
    await requireOwnedContact(ctx, rawId);
    const before = await deleteOwnedContact(cuentaDeps(), scopeOf(ctx), rawId);
    return { message: 'Contacto borrado.', before };
  });
  return r;
}
