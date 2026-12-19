import { classifyProduct, type Section } from '../panel/classify';
import type { BillingCycle, CatalogProduct, Service } from '../providers/billing/types';

/**
 * Cambio de plan (WHMCS `UpgradeProduct`). Reglas puras:
 *  - A qué planes puede pasar un servicio: los del MISMO grupo de producto y del mismo tipo, con precio en
 *    el ciclo de facturación del servicio. (La API de WHMCS no expone los «upgrade packages» de cada
 *    producto; si WHMCS no admite el cambio, `calconly` lo rechaza y el cliente ve el error.)
 *  - Y que se clasifique en la MISMA sección del panel (en «Servidores Bare Metal Cloud» conviven
 *    dedicados, IP y snapshots: una IP no «sube» a snapshot).
 *  - El precio exacto (prorrateo) lo calcula SIEMPRE WHMCS con `calconly=true`. El navegador nunca manda
 *    un precio: solo el id del plan, que se vuelve a comprobar contra esta lista en el servidor.
 */

export interface UpgradeCandidate {
  pid: number;
  name: string;
  /** Precio recurrente del plan en el ciclo del servicio. */
  recurringCents: number;
  currency: string;
  direction: 'up' | 'down' | 'same';
}

const CYCLE_FROM_WHMCS: Record<string, BillingCycle> = {
  'free account': 'free',
  free: 'free',
  'one time': 'onetime',
  onetime: 'onetime',
  monthly: 'monthly',
  quarterly: 'quarterly',
  'semi-annually': 'semiannually',
  semiannually: 'semiannually',
  annually: 'annually',
  biennially: 'biennially',
  triennially: 'triennially',
};

/** Ciclo de WHMCS («Semi-Annually», «Annually»…) → clave de precios. */
export function cycleKey(cycle: string | null | undefined): BillingCycle | null {
  if (!cycle) return null;
  return CYCLE_FROM_WHMCS[cycle.trim().toLowerCase()] ?? null;
}

export type UpgradeBlock = { ok: true; cycle: BillingCycle } | { ok: false; reason: string };

/** ¿Se puede pedir un cambio de plan para este servicio? */
export function upgradeEligibility(service: Pick<Service, 'status' | 'billingCycle'>): UpgradeBlock {
  if (service.status !== 'Active') return { ok: false, reason: 'Solo se puede cambiar el plan de un servicio activo.' };
  const cycle = cycleKey(service.billingCycle);
  if (!cycle || cycle === 'free' || cycle === 'onetime') return { ok: false, reason: 'Este servicio no tiene un ciclo de facturación que admita cambios de plan. Abre un ticket y lo vemos.' };
  return { ok: true, cycle };
}

export function upgradeCandidates(
  service: Pick<Service, 'pid' | 'status' | 'billingCycle' | 'recurringCents' | 'groupName'> & { classification?: { section: Section } },
  catalog: readonly CatalogProduct[],
): UpgradeCandidate[] {
  const eligibility = upgradeEligibility(service);
  if (!eligibility.ok) return [];
  const current = catalog.find(p => p.pid === service.pid);
  if (!current) return [];
  const out: UpgradeCandidate[] = [];
  for (const p of catalog) {
    if (p.pid === current.pid || p.gid !== current.gid || p.type !== current.type || !p.pricing) continue;
    if (service.classification && classifyProduct({ productName: p.name, groupName: service.groupName, type: p.type, module: p.module }).section !== service.classification.section) continue;
    const price = p.pricing.cycles[eligibility.cycle];
    if (price === null || price === undefined || price < 0) continue;
    out.push({
      pid: p.pid,
      name: p.name,
      recurringCents: price,
      currency: p.pricing.currency || 'EUR',
      direction: price > service.recurringCents ? 'up' : price < service.recurringCents ? 'down' : 'same',
    });
  }
  return out.sort((a, b) => a.recurringCents - b.recurringCents || a.pid - b.pid);
}

/** Pasarelas con las que se puede pagar el cambio de plan (las de Cloudin en WHMCS). */
export const UPGRADE_GATEWAYS = ['stripe', 'banktransfer', 'directdebit'] as const;
export type UpgradeGateway = (typeof UPGRADE_GATEWAYS)[number];

export const GATEWAY_LABEL: Record<UpgradeGateway, string> = {
  stripe: 'Tarjeta',
  banktransfer: 'Transferencia bancaria',
  directdebit: 'Domiciliación bancaria',
};

/** La pasarela del servicio si es una de las conocidas; si no, Stripe. */
export function defaultGateway(paymentMethod: string | null | undefined): UpgradeGateway {
  return (UPGRADE_GATEWAYS as readonly string[]).includes(paymentMethod ?? '') ? (paymentMethod as UpgradeGateway) : 'stripe';
}
