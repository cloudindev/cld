import 'server-only';
import { notFound } from 'next/navigation';
import { cache } from 'react';
import { audit } from '../audit';
import type { PanelContext } from '../panel/context';
import { billing } from '../providers';
import { classifiedServices } from '../panel/services';
import type { Contact, Domain, InvoiceDetail, PayMethod, Service, TicketDetail } from '../providers/billing/types';
import type { SubscriptionRef } from '../providers/hosting/types';
import { isOwnedBy, NotOwnedError, parseId, pickOwned } from './ownership-core';

/**
 * GUARDAS DE PROPIEDAD (docs/panel-cliente.md §3.3). Cada acción o página que toca un servicio, dominio,
 * ticket, factura, contacto o forma de pago llama primero al guarda, con el contexto de la sesión y el
 * id que llega de la URL o del formulario (sin validar: el guarda lo valida). El guarda:
 *   1. valida el id (zod);
 *   2. lo busca ENTRE LOS DEL CLIENTE DE LA SESIÓN (o comprueba el `clientId` del recurso);
 *   3. si no es suyo, audita el intento y lanza `NotOwnedError` (las páginas lo convierten en 404 con
 *      `orNotFound`; a un atacante no se le dice si existe).
 * Solo después se llama al proveedor, y siempre con los datos que devuelve el guarda.
 */

// Una lectura por petición aunque varios guardas la necesiten.
const servicesOf = cache((clientId: number) => billing().listServices(clientId));
const domainsOf = cache((clientId: number) => billing().listDomains(clientId));
const contactsOf = cache((clientId: number) => billing().listContacts(clientId));
const payMethodsOf = cache((clientId: number) => billing().listPayMethods(clientId));

async function denied(ctx: PanelContext, targetType: string, rawId: unknown): Promise<never> {
  const error = new NotOwnedError(targetType, rawId);
  await audit({ accountId: ctx.accountId, whmcsClientId: ctx.clientId, action: 'security.ownership_denied', targetType, targetId: error.targetId, result: 'denied' });
  throw error;
}

export async function requireOwnedService(ctx: PanelContext, rawId: unknown): Promise<Service> {
  const id = parseId(rawId);
  if (id === null) return denied(ctx, 'service', rawId);
  const s = pickOwned(await servicesOf(ctx.clientId), id, ctx.clientId, x => x.serviceId, x => x.clientId);
  return s ?? denied(ctx, 'service', id);
}

export async function requireOwnedDomain(ctx: PanelContext, rawId: unknown): Promise<Domain> {
  const id = parseId(rawId);
  if (id === null) return denied(ctx, 'domain', rawId);
  const d = pickOwned(await domainsOf(ctx.clientId), id, ctx.clientId, x => x.domainId, x => x.clientId);
  return d ?? denied(ctx, 'domain', id);
}

/** Por nombre de dominio (p. ej. rutas /panel/dominios/<dominio>/). */
export async function requireOwnedDomainByName(ctx: PanelContext, rawName: unknown): Promise<Domain> {
  let name = '';
  try {
    name = typeof rawName === 'string' ? decodeURIComponent(rawName).trim().toLowerCase() : '';
  } catch {
    // «%» suelto en la URL: no es un nombre válido (antes era un HTTP 500).
  }
  if (!/^[a-z0-9.-]{3,253}$/.test(name)) return denied(ctx, 'domain', 'nombre-no-valido');
  const d = (await domainsOf(ctx.clientId)).find(x => x.domain === name && x.clientId === ctx.clientId);
  return d ?? denied(ctx, 'domain', 'por-nombre');
}

export async function requireOwnedTicket(ctx: PanelContext, rawId: unknown): Promise<TicketDetail> {
  const id = parseId(rawId);
  if (id === null) return denied(ctx, 'ticket', rawId);
  const t = await billing().getTicket(id);
  return t && isOwnedBy(t, ctx.clientId) ? t : denied(ctx, 'ticket', id);
}

export async function requireOwnedInvoice(ctx: PanelContext, rawId: unknown): Promise<InvoiceDetail> {
  const id = parseId(rawId);
  if (id === null) return denied(ctx, 'invoice', rawId);
  const i = await billing().getInvoice(id);
  return i && isOwnedBy(i, ctx.clientId) ? i : denied(ctx, 'invoice', id);
}

export async function requireOwnedContact(ctx: PanelContext, rawId: unknown): Promise<Contact> {
  const id = parseId(rawId);
  if (id === null) return denied(ctx, 'contact', rawId);
  const c = pickOwned(await contactsOf(ctx.clientId), id, ctx.clientId, x => x.contactId, x => x.clientId);
  return c ?? denied(ctx, 'contact', id);
}

export async function requireOwnedPayMethod(ctx: PanelContext, rawId: unknown): Promise<PayMethod> {
  const id = parseId(rawId);
  if (id === null) return denied(ctx, 'paymethod', rawId);
  const p = pickOwned(await payMethodsOf(ctx.clientId), id, ctx.clientId, x => x.payMethodId, x => x.clientId);
  return p ?? denied(ctx, 'paymethod', id);
}

/**
 * Alojamiento del cliente con Plesk → referencia de la suscripción para HostingProvider. Exige que el
 * servicio sea suyo, esté activo o suspendido, sea de Web Cloud gestionado por Plesk y tenga servidor.
 */
export async function requireOwnedSubscription(ctx: PanelContext, rawServiceId: unknown): Promise<{ service: Service; ref: SubscriptionRef }> {
  const service = await requireOwnedService(ctx, rawServiceId);
  const c = (await classifiedServices(ctx.clientId)).find(s => s.serviceId === service.serviceId)?.classification;
  // Sin usuario del sistema no se puede comprobar en Plesk que la suscripción con ese dominio es la de este
  // servicio (podría ser la de otro cliente con el mismo dominio): no se gestiona. Revisión 2026-12-19.
  const managed = c?.universe === 'web-cloud' && c.managedBy === 'plesk' && service.serverId !== null && !!service.domain && !!service.username?.trim();
  if (!managed || !['Active', 'Suspended'].includes(service.status)) return denied(ctx, 'subscription', service.serviceId);
  return { service, ref: { serverId: service.serverId!, domain: service.domain!.toLowerCase(), systemUser: service.username } };
}

/** En páginas: convierte `NotOwnedError` en un 404. */
export async function orNotFound<T>(promise: Promise<T>): Promise<T> {
  try {
    return await promise;
  } catch (error) {
    if (error instanceof NotOwnedError) notFound();
    throw error;
  }
}

export { NotOwnedError };
