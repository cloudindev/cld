import { PLAN_IDS } from '@/lib/whmcs';
import type { BillingCycle, CatalogProduct, TldPrice } from '../providers/billing/types';

/**
 * Catálogo de la compra (área «compra»). Solo se venden desde la web los productos de esta lista, con los
 * mismos ids que enseña la home (`PLAN_IDS` de lib/whmcs.ts) y los complementos de `EXTRA_PIDS`. Los
 * precios salen SIEMPRE de WHMCS (`GetProducts`, `GetTLDPricing`) en cada paso: nunca del navegador ni
 * de lo guardado en el carrito.
 */

export type ProductKind = 'hosting' | 'vps' | 'extra';

/** Complementos que se ofrecen en la configuración de un alojamiento (Securización WordPress). */
export const EXTRA_PIDS = [16] as const;

export const PURCHASABLE_PIDS: readonly number[] = [...PLAN_IDS.web, ...PLAN_IDS.vps, ...EXTRA_PIDS];

/** Ciclos que se venden en la web, en el orden en que se enseñan. */
export const SELLABLE_CYCLES = ['monthly', 'quarterly', 'semiannually', 'annually', 'biennially', 'triennially'] as const satisfies readonly BillingCycle[];
export type SellableCycle = (typeof SELLABLE_CYCLES)[number];

export const CYCLE_LABEL: Record<SellableCycle, string> = {
  monthly: 'Mensual',
  quarterly: 'Trimestral',
  semiannually: 'Semestral',
  annually: 'Anual',
  biennially: 'Bienal (2 años)',
  triennially: 'Trienal (3 años)',
};

export const CYCLE_MONTHS: Record<SellableCycle, number> = { monthly: 1, quarterly: 3, semiannually: 6, annually: 12, biennially: 24, triennially: 36 };

export function isSellableCycle(value: unknown): value is SellableCycle {
  return typeof value === 'string' && (SELLABLE_CYCLES as readonly string[]).includes(value);
}

export function productKind(pid: number): ProductKind | null {
  if ((PLAN_IDS.web as readonly number[]).includes(pid)) return 'hosting';
  if ((PLAN_IDS.vps as readonly number[]).includes(pid)) return 'vps';
  if ((EXTRA_PIDS as readonly number[]).includes(pid)) return 'extra';
  return null;
}

/**
 * Nombre en la compra. En WHMCS los planes nuevos se llaman solo «S», «M», «L» y «XL», igual en hosting que en
 * VPS: en el carrito, el pedido y sus mensajes llevan delante el tipo («Hosting M», «VPS S»). «Correo» se queda.
 */
export function purchaseName(pid: number, name: string): string {
  const kind = productKind(pid);
  if (name.trim().length > 3 || (kind !== 'hosting' && kind !== 'vps')) return name;
  return `${kind === 'vps' ? 'VPS' : 'Hosting'} ${name.trim()}`;
}

/** Un alojamiento necesita un dominio (la suscripción de Plesk se crea con él). VPS y complementos no. */
export function requiresDomain(pid: number): boolean {
  return productKind(pid) === 'hosting';
}

export interface CyclePrice {
  cycle: SellableCycle;
  /** Precio del ciclo en céntimos (sin IVA). */
  priceCents: number;
  setupCents: number;
}

/** Ciclos disponibles de un producto (WHMCS marca con -1, aquí null, los que no se venden). */
export function availableCycles(product: CatalogProduct): CyclePrice[] {
  const pricing = product.pricing;
  if (!pricing) return [];
  return SELLABLE_CYCLES.flatMap(cycle => {
    const price = pricing.cycles[cycle];
    if (price === null || price === undefined || price < 0) return [];
    const setup = pricing.setupFees[cycle];
    return [{ cycle, priceCents: price, setupCents: setup !== null && setup !== undefined && setup > 0 ? setup : 0 }];
  });
}

/** El ciclo pedido si se vende; si no, el anual; si no, el primero que haya. */
export function pickCycle(product: CatalogProduct, wanted: unknown): SellableCycle | null {
  const cycles = availableCycles(product);
  if (cycles.length === 0) return null;
  if (isSellableCycle(wanted) && cycles.some(c => c.cycle === wanted)) return wanted;
  return cycles.find(c => c.cycle === 'annually')?.cycle ?? cycles[0]!.cycle;
}

export function cyclePrice(product: CatalogProduct, cycle: string): CyclePrice | null {
  return availableCycles(product).find(c => c.cycle === cycle) ?? null;
}

/** Precio por mes de un ciclo (para comparar ciclos en pantalla). */
export function monthlyEquivalentCents(price: CyclePrice): number {
  return Math.round(price.priceCents / CYCLE_MONTHS[price.cycle]);
}

export interface TldOffer {
  tld: string;
  registerCents: number | null;
  transferCents: number | null;
  renewCents: number | null;
}

/** TLD que se sugieren al buscar un nombre sin extensión (si WHMCS los vende). */
export const SUGGESTED_TLDS = ['.es', '.com', '.net', '.org', '.eu', '.pro', '.online', '.shop', '.info'] as const;

export function tldOffer(prices: readonly TldPrice[], tld: string): TldOffer | null {
  const p = prices.find(x => x.tld.toLowerCase() === tld.toLowerCase());
  if (!p) return null;
  return { tld: p.tld.toLowerCase(), registerCents: p.registerCents, transferCents: p.transferCents, renewCents: p.renewCents };
}

/** Texto plano de la descripción HTML de WHMCS (para la ficha del producto; nunca se inyecta HTML). */
export function descriptionLines(html: string, max = 6): string[] {
  return html
    .replace(/<\s*(br|\/p|\/li|\/div|\/h\d)\s*\/?>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#0?39;/g, "'")
    .replace(/&euro;/g, '€')
    .split('\n')
    .map(line => line.replace(/\s+/g, ' ').trim())
    .filter(line => line && !/^características:?$/i.test(line))
    .slice(0, max);
}
