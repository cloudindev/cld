import 'server-only';
import { billing } from '../providers';
import { customerMessageOf } from '../providers/errors';
import type { ClientDetails, Domain, InvoiceSummary, TicketCounts } from '../providers/billing/types';
import { isPendingOrder, ordersOf } from '../cuenta/orders';
import { classifiedServices, type ClassifiedService } from './services';
import type { Section, Universe } from './classify';

/**
 * Datos de la página Resumen (/panel/). Cada bloque se carga por separado: si uno falla (p. ej. los
 * tickets, porque la credencial de WHMCS aún no tiene GetTickets), el resto se muestra igual y ese
 * bloque enseña su estado de error.
 */

export type Block<T> = { ok: true; data: T } | { ok: false; message: string };

async function block<T>(fn: () => Promise<T>): Promise<Block<T>> {
  try {
    return { ok: true, data: await fn() };
  } catch (error) {
    return { ok: false, message: customerMessageOf(error) };
  }
}

export interface Renewal {
  kind: 'service' | 'domain';
  id: number;
  name: string;
  detail: string;
  date: string;
  amountCents: number;
  href: string;
  autoRenew: boolean | null;
}

const UNIVERSE_HREF: Record<Universe, string> = {
  'bare-metal': '/panel/bare-metal/vps/',
  'web-cloud': '/panel/web-cloud/alojamientos/',
  otros: '/panel/otros/',
};

export function serviceHref(s: ClassifiedService): string {
  const c = s.classification;
  if (c.universe === 'web-cloud') return c.section === 'email' ? `/panel/web-cloud/correo/${s.serviceId}/` : `/panel/web-cloud/alojamientos/${s.serviceId}/`;
  if (c.universe === 'bare-metal') {
    const base = { vps: 'vps', dedicated: 'dedicados', licenses: 'licencias', ip: 'ip', 'baremetal-addon': 'vps' }[c.section as 'vps'] ?? 'vps';
    return `/panel/bare-metal/${base}/${s.serviceId}/`;
  }
  return `/panel/otros/${s.serviceId}/`;
}

export interface Summary {
  client: Block<ClientDetails>;
  invoices: Block<{ unpaid: InvoiceSummary[]; totalDueCents: number; currency: string }>;
  services: Block<{ byUniverse: Record<Universe, number>; bySection: Partial<Record<Section, number>>; active: number; suspended: number }>;
  domains: Block<{ total: number; active: number; expiringSoon: number }>;
  renewals: Block<Renewal[]>;
  tickets: Block<TicketCounts>;
  /** Pedidos pendientes de activar (los activos ya son servicios). */
  orders: Block<{ pending: number; totalCents: number }>;
}

export const DAYS_AHEAD = 60;

export function upcomingRenewals(services: ClassifiedService[], domains: Domain[], today: string, until: string): Renewal[] {
  const out: Renewal[] = [];
  for (const s of services) {
    if (!['Active', 'Suspended'].includes(s.status) || !s.nextDueDate) continue;
    if (s.billingCycle && /one ?time|free/i.test(s.billingCycle)) continue;
    if (s.nextDueDate > until) continue;
    out.push({ kind: 'service', id: s.serviceId, name: s.productName, detail: s.domain ?? s.groupName, date: s.nextDueDate, amountCents: s.recurringCents, href: serviceHref(s), autoRenew: null });
  }
  for (const d of domains) {
    if (d.status !== 'Active' || !d.expiryDate || d.expiryDate > until) continue;
    out.push({ kind: 'domain', id: d.domainId, name: d.domain, detail: 'Dominio', date: d.expiryDate, amountCents: d.recurringCents, href: `/panel/dominios/${encodeURIComponent(d.domain)}/`, autoRenew: d.autoRenew });
  }
  void today;
  return out.sort((a, b) => a.date.localeCompare(b.date));
}

export async function loadSummary(clientId: number, now = new Date()): Promise<Summary> {
  const b = billing();
  const today = now.toISOString().slice(0, 10);
  const until = new Date(now.getTime() + DAYS_AHEAD * 86_400_000).toISOString().slice(0, 10);

  const servicesP = block(() => classifiedServices(clientId));
  const domainsP = block(() => b.listDomains(clientId));

  const [client, invoices, services, domains, tickets, orders] = await Promise.all([
    block(() => b.getClientDetails(clientId)),
    block(async () => {
      const { invoices: unpaid } = await b.listInvoices(clientId, { status: 'Unpaid', limit: 50 });
      return { unpaid, totalDueCents: unpaid.reduce((sum, i) => sum + i.balanceCents, 0), currency: unpaid[0]?.currencyCode ?? 'EUR' };
    }),
    servicesP,
    domainsP,
    block(() => b.ticketCounts(clientId)),
    block(async () => {
      const pending = (await ordersOf(clientId)).filter(isPendingOrder);
      return { pending: pending.length, totalCents: pending.reduce((sum, o) => sum + o.amountCents, 0) };
    }),
  ]);

  const servicesBlock: Summary['services'] = services.ok
    ? {
        ok: true,
        data: {
          byUniverse: services.data.reduce<Record<Universe, number>>(
            (acc, s) => {
              if (['Active', 'Suspended', 'Pending'].includes(s.status)) acc[s.classification.universe] += 1;
              return acc;
            },
            { 'bare-metal': 0, 'web-cloud': 0, otros: 0 },
          ),
          bySection: services.data.reduce<Partial<Record<Section, number>>>((acc, s) => {
            if (['Active', 'Suspended', 'Pending'].includes(s.status)) acc[s.classification.section] = (acc[s.classification.section] ?? 0) + 1;
            return acc;
          }, {}),
          active: services.data.filter(s => s.status === 'Active').length,
          suspended: services.data.filter(s => s.status === 'Suspended').length,
        },
      }
    : services;

  const domainsBlock: Summary['domains'] = domains.ok
    ? {
        ok: true,
        data: {
          total: domains.data.length,
          active: domains.data.filter(d => d.status === 'Active').length,
          expiringSoon: domains.data.filter(d => d.status === 'Active' && d.expiryDate !== null && d.expiryDate <= until).length,
        },
      }
    : domains;

  const renewals: Summary['renewals'] =
    services.ok || domains.ok
      ? { ok: true, data: upcomingRenewals(services.ok ? services.data : [], domains.ok ? domains.data : [], today, until) }
      : { ok: false, message: services.message };

  return { client, invoices, services: servicesBlock, domains: domainsBlock, renewals, tickets, orders };
}

export { UNIVERSE_HREF };

/** Accesos del Resumen por universo (integración, 2026-12-19): cada sección con su número y su lista. */
export interface SectionLink {
  label: string;
  href: string;
  count: number;
}

export function universeSections(bySection: Partial<Record<Section, number>>): Record<Universe, SectionLink[]> {
  const n = (...keys: Section[]) => keys.reduce((sum, k) => sum + (bySection[k] ?? 0), 0);
  return {
    'bare-metal': [
      { label: 'VPS', href: '/panel/bare-metal/vps/', count: n('vps', 'baremetal-addon') },
      { label: 'Dedicados', href: '/panel/bare-metal/dedicados/', count: n('dedicated') },
      { label: 'Licencias', href: '/panel/bare-metal/licencias/', count: n('licenses') },
      { label: 'IP', href: '/panel/bare-metal/ip/', count: n('ip') },
    ],
    'web-cloud': [
      { label: 'Alojamientos', href: '/panel/web-cloud/alojamientos/', count: n('hosting') },
      { label: 'Correo', href: '/panel/web-cloud/correo/', count: n('email') },
    ],
    otros: [{ label: 'Servicios', href: '/panel/otros/', count: n('ssl', 'software-license', 'domain-service', 'agency') }],
  };
}

/** La lista a la que lleva la tarjeta de un universo: la primera sección con servicios. */
export function universeHref(universe: Universe, bySection: Partial<Record<Section, number>>): string {
  return universeSections(bySection)[universe].find(x => x.count > 0)?.href ?? UNIVERSE_HREF[universe];
}
