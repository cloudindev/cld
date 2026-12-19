import 'server-only';
import { notFound, redirect } from 'next/navigation';
import { cache } from 'react';
import { isOwnedBy } from '../guards/ownership-core';
import { orNotFound, requireOwnedService } from '../guards/ownership';
import { requirePanelContext, type PanelContext } from '../panel/context';
import { classifiedServices, type ClassifiedService } from '../panel/services';
import { billing, infra } from '../providers';
import type { InvoiceSummary, ServiceAddon } from '../providers/billing/types';
import { customerMessageOf } from '../providers/errors';
import type { InfraServer, OsImage, Snapshot } from '../providers/infra/types';
import { infraRefOf } from './operations';
import type { PendingCancellation } from './rules';
import { anyServiceHref, belongsTo, detailHref, sectionsOf, type ServiceRoute } from './sections';
import { pendingCancellation } from './stores';
import { upgradeCandidates, type UpgradeCandidate } from './upgrade';

/**
 * Datos de las páginas del área «baremetal». Cada bloque se carga por separado y, si falla (p. ej. porque
 * la credencial de WHMCS aún no tiene GetClientsAddons), devuelve un error con el mensaje para el cliente
 * sin tumbar el resto de la página.
 */

export type Block<T> = { ok: true; data: T } | { ok: false; message: string };

export async function block<T>(fn: () => Promise<T>): Promise<Block<T>> {
  try {
    return { ok: true, data: await fn() };
  } catch (error) {
    return { ok: false, message: customerMessageOf(error) };
  }
}

const STATUS_ORDER: Record<string, number> = { Active: 0, Suspended: 1, Pending: 2 };

/** Activos primero, luego por próximo vencimiento. */
export function sortServices<T extends { status: string; nextDueDate: string | null; serviceId: number }>(list: T[]): T[] {
  return [...list].sort((a, b) => (STATUS_ORDER[a.status] ?? 9) - (STATUS_ORDER[b.status] ?? 9) || (a.nextDueDate ?? '9999').localeCompare(b.nextDueDate ?? '9999') || a.serviceId - b.serviceId);
}

/** Servicios del cliente de la sesión en una ruta del área. */
export async function servicesForRoute(clientId: number, route: ServiceRoute): Promise<ClassifiedService[]> {
  const all = await classifiedServices(clientId);
  const sections = sectionsOf(route);
  return sortServices(all.filter(s => s.clientId === clientId && (sections === 'all' ? s.classification.universe === 'otros' : s.classification.universe === 'bare-metal' && sections.includes(s.classification.section))));
}

/** Complementos de Bare Metal facturados como servicio propio (snapshot, backup, disco…). */
export async function bareMetalAddonServices(clientId: number): Promise<ClassifiedService[]> {
  const all = await classifiedServices(clientId);
  return sortServices(all.filter(s => s.clientId === clientId && s.classification.universe === 'bare-metal' && s.classification.section === 'baremetal-addon'));
}

/**
 * Ficha de un servicio: sesión → guarda de propiedad → clasificación. Si el servicio es del cliente pero
 * de otra sección, se redirige a su ficha (p. ej. un alojamiento abierto con la URL de VPS).
 */
export const ownedServiceFor = cache(async (route: ServiceRoute, rawId: string): Promise<{ ctx: PanelContext; service: ClassifiedService }> => {
  const ctx = await requirePanelContext(`/panel/${route === 'otros' ? 'otros' : `bare-metal/${route}`}/`);
  const owned = await orNotFound(requireOwnedService(ctx, rawId));
  const service = (await classifiedServices(ctx.clientId)).find(s => s.serviceId === owned.serviceId && isOwnedBy(s, ctx.clientId));
  if (!service) notFound();
  if (!belongsTo(route, service.classification)) redirect(anyServiceHref(service.serviceId, service.classification));
  return { ctx, service };
});

/** Complementos (GetClientsAddons) de un servicio YA comprobado como del cliente. */
export async function addonsOf(clientId: number, service: ClassifiedService): Promise<Block<ServiceAddon[]>> {
  return block(async () => {
    const addons = await billing().listAddons(clientId);
    // Defensa en profundidad: solo los del servicio pedido, que ya pasó el guarda.
    return addons.filter(a => a.serviceId === service.serviceId);
  });
}

const RECENT_INVOICES = 15;
const SERVICE_LINE_TYPES = new Set(['hosting', 'upgrade', 'setup', 'promohosting', 'prorata']);

/**
 * Facturas recientes que incluyen el servicio (o sus complementos). WHMCS no filtra facturas por servicio:
 * se miran las últimas facturas del cliente y sus líneas (`relid`).
 */
export async function invoicesOf(clientId: number, serviceId: number, addonIds: number[] = []): Promise<Block<InvoiceSummary[]>> {
  return block(async () => {
    const { invoices } = await billing().listInvoices(clientId, { limit: RECENT_INVOICES });
    const details = await Promise.all(invoices.filter(i => i.clientId === clientId).map(i => billing().getInvoice(i.invoiceId).catch(() => null)));
    const addonSet = new Set(addonIds);
    return details
      .filter((d): d is NonNullable<typeof d> => !!d && isOwnedBy(d, clientId))
      .filter(d => d.lines.some(l => (l.relId === serviceId && SERVICE_LINE_TYPES.has((l.type ?? '').toLowerCase())) || (l.relId !== null && (l.type ?? '').toLowerCase() === 'addon' && addonSet.has(l.relId))))
      .map(({ lines: _l, transactions: _t, notes: _n, ...summary }) => summary);
  });
}

export interface InfraState {
  provider: string;
  writeEnabled: boolean;
  server: InfraServer | null;
  snapshots: Snapshot[];
}

/** Estado de la máquina en el proveedor de infraestructura (null = sin gestión desde el panel). */
export async function infraStateOf(service: ClassifiedService, route: 'vps' | 'dedicados'): Promise<Block<InfraState>> {
  return block(async () => {
    const provider = infra();
    const ref = infraRefOf(service, route);
    const server = await provider.getServer(ref);
    const snapshots = server?.capabilities.includes('snapshots') ? await provider.listSnapshots(ref) : [];
    return { provider: provider.name, writeEnabled: provider.writeEnabled, server, snapshots };
  });
}

export async function imagesOf(service: ClassifiedService, route: 'vps' | 'dedicados'): Promise<Block<OsImage[]>> {
  return block(() => infra().listImages(infraRefOf(service, route)));
}

export async function upgradeOptionsOf(service: ClassifiedService): Promise<Block<UpgradeCandidate[]>> {
  return block(async () => upgradeCandidates(service, await billing().listProducts()));
}

export async function pendingCancellationOf(ctx: PanelContext, service: ClassifiedService): Promise<PendingCancellation | null> {
  return pendingCancellation(ctx.source, ctx.clientId, service.serviceId);
}

export function billingWritesEnabled(): boolean {
  return billing().writeEnabled;
}

export { detailHref };
