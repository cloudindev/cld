import 'server-only';
import { redirect } from 'next/navigation';
import { cache } from 'react';
import { requireOwnedService, requireOwnedSubscription } from '../guards/ownership';
import { NotOwnedError } from '../guards/ownership-core';
import type { PanelContext } from '../panel/context';
import { requirePanelContext } from '../panel/context';
import { classifiedServices, type ClassifiedService } from '../panel/services';
import { customerMessageOf, isProviderError, type ProviderErrorKind } from '../providers/errors';
import type { SubscriptionRef } from '../providers/hosting/types';
import { isManageable, isWritable, sectionHref, type WebCloudSection } from './policy';

/**
 * Carga de las fichas de Web Cloud (páginas). Orden obligatorio (docs/panel/areas.md):
 * contexto de sesión → guarda de propiedad (`requireOwnedService` y, si el alojamiento se gestiona con
 * Plesk, `requireOwnedSubscription`) → proveedor con la `SubscriptionRef` que devuelve el guarda.
 */

export interface HostingPage {
  ctx: PanelContext;
  service: ClassifiedService;
  /** Null si el servicio no se puede gestionar con Plesk (sin servidor, cancelado, pendiente…). */
  ref: SubscriptionRef | null;
  /** Se puede escribir (activo). Suspendido = solo lectura. */
  writable: boolean;
  section: WebCloudSection;
  base: string;
}

/** Referencia de la suscripción con el nombre del servidor de WHMCS como respaldo para encontrarlo. */
export async function ownedSubscription(ctx: PanelContext, rawServiceId: unknown): Promise<{ service: ClassifiedService; ref: SubscriptionRef }> {
  const { service, ref } = await requireOwnedSubscription(ctx, rawServiceId);
  const classified = (await classifiedServices(ctx.clientId)).find(s => s.serviceId === service.serviceId);
  if (!classified) throw new NotOwnedError('subscription', service.serviceId);
  return { service: classified, ref: { ...ref, serverHostname: service.serverHostname } };
}

/**
 * Ficha de un alojamiento o plan de correo del cliente. Si el id no es suyo (o no es de Web Cloud), 404.
 * Si es de la otra sección (un plan de correo abierto como alojamiento), redirige a su URL.
 */
export const requireHosting = cache(async (rawId: string, section: WebCloudSection, subpath = ''): Promise<HostingPage> => {
  const ctx = await requirePanelContext(`${sectionHref(section)}${encodeURIComponent(rawId)}/${subpath}`);
  const owned = await requireOwnedService(ctx, rawId);
  const service = (await classifiedServices(ctx.clientId)).find(s => s.serviceId === owned.serviceId);
  if (!service || service.classification.universe !== 'web-cloud') throw new NotOwnedError('service', owned.serviceId);
  const actual: WebCloudSection = service.classification.section === 'email' ? 'email' : 'hosting';
  if (actual !== section) redirect(`${sectionHref(actual)}${service.serviceId}/`);
  let ref: SubscriptionRef | null = null;
  if (isManageable(service)) ref = (await ownedSubscription(ctx, service.serviceId)).ref;
  return { ctx, service, ref, writable: ref !== null && isWritable(service), section, base: `${sectionHref(section)}${service.serviceId}/` };
});

export type Loaded<T> = { ok: true; data: T } | { ok: false; message: string; kind: ProviderErrorKind | 'unknown' };

/** Ejecuta una lectura del proveedor y convierte el error en un mensaje para el cliente (nunca el interno). */
export async function load<T>(fn: () => Promise<T>): Promise<Loaded<T>> {
  try {
    return { ok: true, data: await fn() };
  } catch (error) {
    if (error instanceof NotOwnedError) throw error;
    return { ok: false, message: customerMessageOf(error), kind: isProviderError(error) ? error.kind : 'unknown' };
  }
}
