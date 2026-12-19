import 'server-only';
import { cache } from 'react';
import { env } from '../env';
import { NotOwnedError, requireOwnedDomain, requireOwnedService } from '../guards/ownership';
import { log } from '../log';
import type { PanelContext } from '../panel/context';
import { classifiedServices } from '../panel/services';
import { serviceHref } from '../panel/summary';
import { billing } from '../providers';
import type { Domain, Service, SupportDepartment, TicketCounts, TicketSummary } from '../providers/billing/types';
import { providerErrorOf, supportCustomerMessage } from './errors';
import { departmentIdForKey, readPrefill, relatedValue, sortTickets, visibleDepartments, type RelatedRef } from './rules';

/**
 * Lecturas del área «soporte». Todas reciben el contexto del panel: el `clientId` sale SIEMPRE de la
 * sesión. Lo que falla se devuelve como bloque `{ ok: false }` con un mensaje para el cliente, para que la
 * página pinte su estado de error sin romper el resto.
 */

export type Loaded<T> = { ok: true; data: T } | { ok: false; message: string; unavailable: boolean };

/** `permission_denied` / `not_configured`: la función aún no está activada (no es una avería). */
export function isUnavailable(error: unknown): boolean {
  const kind = providerErrorOf(error)?.kind;
  return kind === 'permission_denied' || kind === 'not_configured';
}

async function load<T>(what: string, fn: () => Promise<T>): Promise<Loaded<T>> {
  try {
    return { ok: true, data: await fn() };
  } catch (error) {
    log.warn('soporte.load_failed', { what, kind: providerErrorOf(error)?.kind ?? 'error' });
    return { ok: false, message: supportCustomerMessage(error), unavailable: isUnavailable(error) };
  }
}

/** Enlaces del área de clientes de WHMCS, para cuando los tickets aún no se pueden usar desde aquí. */
export function whmcsSupportLinks(): { list: string; open: string; ticket: (tid: string) => string } {
  const base = env().WHMCS_CLIENT_AREA_URL.replace(/\/+$/, '');
  return {
    list: `${base}/supporttickets.php`,
    open: `${base}/submitticket.php`,
    ticket: tid => `${base}/viewticket.php?tid=${encodeURIComponent(tid)}`,
  };
}

export const SUPPORT_PHONE = { label: '900 433 400', href: 'tel:+34900433400' };

// ─── departamentos ───────────────────────────────────────────────────────────

export const departments = cache(async (): Promise<SupportDepartment[]> => {
  const all = await billing().listDepartments();
  return visibleDepartments(all, process.env.SUPPORT_DEPARTMENT_IDS);
});

export function loadDepartments(): Promise<Loaded<SupportDepartment[]>> {
  return load('departments', departments);
}

// ─── tickets ─────────────────────────────────────────────────────────────────

const PAGE = 100;
const MAX_PAGES = 5;

/** Todos los tickets del cliente (hasta 500), con el nombre del departamento y ordenados. */
export const ticketsOf = cache(async (clientId: number): Promise<TicketSummary[]> => {
  const b = billing();
  const out: TicketSummary[] = [];
  for (let page = 0; page < MAX_PAGES; page += 1) {
    const { total, tickets } = await b.listTickets(clientId, { limit: PAGE, offset: page * PAGE });
    // Defensa en profundidad: aunque WHMCS filtra por cliente, solo se quedan los del cliente de la sesión.
    out.push(...tickets.filter(t => t.clientId === clientId));
    if (tickets.length < PAGE || out.length >= total) break;
  }
  const names = new Map((await b.listDepartments().catch(() => [])).map(d => [d.departmentId, d.name]));
  const unique = [...new Map(out.map(t => [t.ticketId, t])).values()];
  return sortTickets(unique.map(t => ({ ...t, departmentName: t.departmentName ?? names.get(t.departmentId) ?? null })));
});

export function loadTickets(ctx: PanelContext): Promise<Loaded<TicketSummary[]>> {
  return load('tickets', () => ticketsOf(ctx.clientId));
}

/** Contadores del cliente (para el menú). */
export async function ticketCountsFor(ctx: PanelContext): Promise<TicketCounts | null> {
  try {
    return await billing().ticketCounts(ctx.clientId);
  } catch {
    return null;
  }
}

// ─── servicio o dominio relacionado ──────────────────────────────────────────

export interface RelatedOption {
  value: string;
  label: string;
  group: 'Servicios' | 'Dominios';
}

const INACTIVE = new Set(['terminated', 'cancelled', 'fraud', 'transferred away']);

function serviceLabel(s: Pick<Service, 'productName' | 'domain' | 'serviceId'>): string {
  return s.domain ? `${s.productName} · ${s.domain}` : `${s.productName} (n.º ${s.serviceId})`;
}

/** Opciones del desplegable «¿Sobre qué servicio?»: solo servicios y dominios del cliente, los vivos primero. */
export async function relatedOptions(ctx: PanelContext): Promise<Loaded<RelatedOption[]>> {
  return load('related', async () => {
    const b = billing();
    const [services, domains] = await Promise.all([b.listServices(ctx.clientId), b.listDomains(ctx.clientId)]);
    const live = <T extends { status: string }>(x: T) => !INACTIVE.has(x.status.toLowerCase());
    const svc = services
      .filter(s => s.clientId === ctx.clientId && live(s))
      .map<RelatedOption>(s => ({ value: relatedValue({ kind: 'service', id: s.serviceId }), label: serviceLabel(s), group: 'Servicios' }));
    const dom = domains
      .filter(d => d.clientId === ctx.clientId && live(d))
      .map<RelatedOption>(d => ({ value: relatedValue({ kind: 'domain', id: d.domainId }), label: d.domain, group: 'Dominios' }));
    return [...svc, ...dom];
  });
}

export interface RelatedInfo {
  label: string;
  href: string | null;
  kind: 'service' | 'domain';
}

/**
 * Nombre y enlace del servicio o dominio asociado a un ticket, SOLO si es del cliente de la sesión.
 * Si no lo es (o ya no existe) no se enseña nada de él.
 */
export async function relatedInfo(ctx: PanelContext, related: RelatedRef | null): Promise<RelatedInfo | null> {
  if (!related) return null;
  try {
    if (related.kind === 'service') {
      const s = (await classifiedServices(ctx.clientId)).find(x => x.serviceId === related.id && x.clientId === ctx.clientId);
      return s ? { kind: 'service', label: serviceLabel(s), href: serviceHref(s) } : null;
    }
    const d: Domain | undefined = (await billing().listDomains(ctx.clientId)).find(x => x.domainId === related.id && x.clientId === ctx.clientId);
    return d ? { kind: 'domain', label: d.domain, href: `/panel/dominios/${encodeURIComponent(d.domain)}/` } : null;
  } catch {
    return null;
  }
}

// ─── precarga de «Abrir un ticket» ───────────────────────────────────────────

export interface Prefill {
  related: string | null;
  /** Lo pedido no era del cliente (o no existe): se avisa sin decir más. */
  relatedRejected: boolean;
  subject: string;
  departmentId: number | null;
}

/**
 * Lee la URL (`?servicio=`, `?dominio=`, `?asunto=`, `?departamento=`) y pasa el servicio o dominio por
 * el guarda de propiedad: si no es del cliente, no se preselecciona (y el guarda lo audita).
 */
export async function resolvePrefill(ctx: PanelContext, params: Record<string, string | string[] | undefined>, depts: readonly SupportDepartment[]): Promise<Prefill> {
  const raw = readPrefill(params);
  let related: RelatedRef | null = null;
  let relatedRejected = false;
  try {
    if (raw.serviceId) related = { kind: 'service', id: (await requireOwnedService(ctx, raw.serviceId)).serviceId };
    else if (raw.domainId) related = { kind: 'domain', id: (await requireOwnedDomain(ctx, raw.domainId)).domainId };
  } catch (error) {
    if (!(error instanceof NotOwnedError)) log.warn('soporte.prefill_failed', { kind: providerErrorOf(error)?.kind ?? 'error' });
    relatedRejected = error instanceof NotOwnedError;
  }
  let departmentId = raw.department ? departmentIdForKey(depts, raw.department) : null;
  // Sin departamento pedido y con un servicio o dominio: soporte técnico.
  if (departmentId === null && related) departmentId = departmentIdForKey(depts, 'tecnico');
  return { related: related ? relatedValue(related) : null, relatedRejected, subject: raw.subject ?? '', departmentId };
}
