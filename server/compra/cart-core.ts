import { z } from 'zod';
import type { CartItem } from '../db/schema';
import type { CatalogProduct, NewOrderInput, TldPrice } from '../providers/billing/types';
import { CYCLE_LABEL, cyclePrice, isSellableCycle, productKind, requiresDomain, tldOffer, type SellableCycle } from './catalog';
import { parseDomain } from './domain';
import { estimateTax, type TaxEstimate, type TaxSubject } from './tax';

/**
 * Reglas del carrito (sin base de datos ni red: se prueban con Vitest).
 *
 * El carrito es una lista de líneas `CartItem` (server/db/schema.ts):
 *  - `product`: un producto de WHMCS con su ciclo y, si es un alojamiento, su dominio;
 *  - `domain`: registro o transferencia de un dominio (siempre por DonDominio).
 * Un alojamiento con dominio NUEVO tiene además una línea `domain` con el mismo nombre; con «uso mi
 * dominio» no la tiene. Los complementos (`extra`) van con el dominio de su alojamiento.
 */

export type ProductLine = Extract<CartItem, { kind: 'product' }>;
export type DomainLine = Extract<CartItem, { kind: 'domain' }>;
export type DomainMode = 'register' | 'transfer' | 'own';

export const MAX_LINES = 10;

/** Esquema de lo guardado en la base de datos: si algo no cuadra (versión vieja, manipulación), se descarta. */
const productLineSchema = z.object({
  kind: z.literal('product'),
  pid: z.number().int().positive(),
  billingCycle: z.string().max(20),
  domain: z.string().max(253).optional(),
});
const domainLineSchema = z.object({
  kind: z.literal('domain'),
  action: z.enum(['register', 'transfer']),
  domain: z.string().max(253),
  years: z.number().int().min(1).max(10),
  idProtection: z.boolean().optional(),
});
export const cartItemsSchema = z.array(z.discriminatedUnion('kind', [productLineSchema, domainLineSchema])).max(MAX_LINES);

export function sanitizeItems(raw: unknown): CartItem[] {
  const parsed = cartItemsSchema.safeParse(raw);
  return parsed.success ? parsed.data : [];
}

/** Clave estable de una línea (para que un formulario viejo no borre otra línea si el carrito cambió). */
export function lineKey(item: CartItem): string {
  if (item.kind === 'product') return `p:${item.pid}:${item.domain ?? ''}`;
  if (item.kind === 'domain') return `d:${item.action}:${item.domain}`;
  return `a:${item.addonId}`;
}

export class CartError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'CartError';
  }
}

function assertRoom(items: readonly CartItem[], extra = 1): void {
  if (items.length + extra > MAX_LINES) throw new CartError(`El carrito admite como máximo ${MAX_LINES} líneas.`);
}

function lineAt(items: readonly CartItem[], index: number, key: string): CartItem {
  const item = items[index];
  if (!item || lineKey(item) !== key) throw new CartError('El carrito ha cambiado. Revisa los datos e inténtalo de nuevo.');
  return item;
}

export function addProduct(items: readonly CartItem[], pid: number, cycle: SellableCycle): { items: CartItem[]; index: number } {
  if (!productKind(pid)) throw new CartError('Ese producto no se puede contratar desde la web.');
  assertRoom(items);
  const next = [...items, { kind: 'product' as const, pid, billingCycle: cycle }];
  return { items: next, index: next.length - 1 };
}

export function setProductCycle(items: readonly CartItem[], index: number, key: string, cycle: SellableCycle): CartItem[] {
  const item = lineAt(items, index, key);
  if (item.kind !== 'product') throw new CartError('Esa línea no es un producto.');
  return items.map((it, i) => (i === index ? { ...item, billingCycle: cycle } : it));
}

/** Añade (o cambia de registro a transferencia) un dominio suelto. */
export function addDomain(items: readonly CartItem[], action: 'register' | 'transfer', domain: string): CartItem[] {
  const existing = items.findIndex(it => it.kind === 'domain' && it.domain === domain);
  if (existing >= 0) return items.map((it, i) => (i === existing ? { kind: 'domain' as const, action, domain, years: 1 } : it));
  assertRoom(items);
  return [...items, { kind: 'domain', action, domain, years: 1 }];
}

function usedByProduct(items: readonly CartItem[], domain: string, exceptIndex: number): boolean {
  return items.some((it, i) => i !== exceptIndex && it.kind === 'product' && it.domain === domain && productKind(it.pid) === 'hosting');
}

/**
 * Dominio de un alojamiento: registrar uno nuevo, transferirlo o usar uno propio. Mantiene la línea de
 * dominio y los complementos del alojamiento coherentes con el nombre elegido.
 */
export function setProductDomain(items: readonly CartItem[], index: number, key: string, mode: DomainMode, domain: string): CartItem[] {
  const item = lineAt(items, index, key);
  if (item.kind !== 'product' || !requiresDomain(item.pid)) throw new CartError('Este producto no lleva dominio.');
  const previous = item.domain;
  let next: CartItem[] = items.map((it, i) => (i === index ? { ...item, domain } : it));
  // Complementos del alojamiento: siguen al dominio.
  if (previous) next = next.map(it => (it.kind === 'product' && productKind(it.pid) === 'extra' && it.domain === previous ? { ...it, domain } : it));
  // La línea del dominio anterior sobra si ningún otro alojamiento lo usa.
  if (previous && previous !== domain && !usedByProduct(next, previous, index)) {
    next = next.filter(it => !(it.kind === 'domain' && it.domain === previous));
  }
  if (mode === 'own') return next.filter(it => !(it.kind === 'domain' && it.domain === domain));
  return addDomain(next, mode, domain);
}

/**
 * Paso «¿Añades alojamiento?»: un alojamiento para un dominio que ya está en el carrito (registro o
 * transferencia). El dominio tiene que estar en el carrito y no tener ya otro alojamiento.
 */
export function addHostingForDomain(items: readonly CartItem[], pid: number, cycle: SellableCycle, domain: string): CartItem[] {
  if (productKind(pid) !== 'hosting') throw new CartError('Ese plan no es un alojamiento.');
  if (!items.some(it => it.kind === 'domain' && it.domain === domain)) throw new CartError('Ese dominio no está en el carrito.');
  if (usedByProduct(items, domain, -1)) throw new CartError('Ese dominio ya tiene alojamiento.');
  assertRoom(items);
  return [...items, { kind: 'product', pid, billingCycle: cycle, domain }];
}

/** Dominios sueltos del carrito que todavía no tienen alojamiento (para ofrecérselo). */
export function domainsWithoutHosting(items: readonly CartItem[]): string[] {
  return items.flatMap(it => (it.kind === 'domain' && !usedByProduct(items, it.domain, -1) ? [it.domain] : []));
}

/** Quita una línea. Si es un alojamiento, también sus complementos. */
export function removeLine(items: readonly CartItem[], index: number, key: string): CartItem[] {
  const item = lineAt(items, index, key);
  let next = items.filter((_, i) => i !== index);
  if (item.kind === 'product' && productKind(item.pid) === 'hosting' && item.domain) {
    const domain = item.domain;
    if (!usedByProduct(items, domain, index)) next = next.filter(it => !(it.kind === 'product' && productKind(it.pid) === 'extra' && it.domain === domain));
  }
  return next;
}

/** Activa o quita un complemento de un alojamiento (mismo ciclo y mismo dominio que el alojamiento). */
export function setExtra(items: readonly CartItem[], hostingIndex: number, key: string, extraPid: number, on: boolean): CartItem[] {
  const hosting = lineAt(items, hostingIndex, key);
  if (hosting.kind !== 'product' || productKind(hosting.pid) !== 'hosting') throw new CartError('Los complementos van con un alojamiento.');
  if (productKind(extraPid) !== 'extra') throw new CartError('Ese complemento no existe.');
  if (!hosting.domain) throw new CartError('Elige antes el dominio del alojamiento.');
  const domain = hosting.domain;
  const present = items.some(it => it.kind === 'product' && it.pid === extraPid && it.domain === domain);
  if (on && !present) {
    assertRoom(items);
    return [...items, { kind: 'product', pid: extraPid, billingCycle: hosting.billingCycle, domain }];
  }
  if (!on) return items.filter(it => !(it.kind === 'product' && it.pid === extraPid && it.domain === domain));
  return [...items];
}

/** Modo de dominio de un alojamiento según las líneas del carrito. */
export function domainModeOf(items: readonly CartItem[], product: ProductLine): DomainMode | null {
  if (!product.domain) return null;
  const line = items.find((it): it is DomainLine => it.kind === 'domain' && it.domain === product.domain);
  return line ? line.action : 'own';
}

// ─── presupuesto ─────────────────────────────────────────────────────────────

export interface QuoteLine {
  index: number;
  key: string;
  kind: 'product' | 'domain';
  title: string;
  detail: string;
  /** Precio del primer periodo, sin IVA, en céntimos (incluye la cuota de alta si la hay). */
  amountCents: number;
  setupCents: number;
  pid: number | null;
  cycle: string | null;
  domain: string | null;
}

export interface CartIssue {
  index: number | null;
  message: string;
}

export interface Quote {
  lines: QuoteLine[];
  subtotalCents: number;
  currency: string;
  issues: CartIssue[];
}

export function buildQuote(items: readonly CartItem[], products: readonly CatalogProduct[], tlds: readonly TldPrice[]): Quote {
  const lines: QuoteLine[] = [];
  const issues: CartIssue[] = [];
  const currency = products.find(p => p.pricing)?.pricing?.currency ?? tlds[0]?.currency ?? 'EUR';
  items.forEach((item, index) => {
    const key = lineKey(item);
    if (item.kind === 'product') {
      const product = products.find(p => p.pid === item.pid);
      const kind = productKind(item.pid);
      if (!product || !kind) {
        issues.push({ index, message: 'Este producto ya no está disponible. Quítalo del carrito.' });
        return;
      }
      const price = isSellableCycle(item.billingCycle) ? cyclePrice(product, item.billingCycle) : null;
      if (!price) issues.push({ index, message: `Elige un periodo de pago disponible para ${product.name}.` });
      if (kind === 'hosting' && !item.domain) issues.push({ index, message: `Elige el dominio de ${product.name}.` });
      if (kind === 'extra' && !items.some(it => it.kind === 'product' && productKind(it.pid) === 'hosting' && it.domain === item.domain)) {
        issues.push({ index, message: `${product.name} va con un alojamiento.` });
      }
      lines.push({
        index,
        key,
        kind: 'product',
        title: product.name,
        detail: [price ? CYCLE_LABEL[price.cycle] : 'Periodo no disponible', item.domain ?? null].filter(Boolean).join(' · '),
        amountCents: price ? price.priceCents + price.setupCents : 0,
        setupCents: price?.setupCents ?? 0,
        pid: item.pid,
        cycle: price?.cycle ?? null,
        domain: item.domain ?? null,
      });
      return;
    }
    if (item.kind === 'domain') {
      const parsed = parseDomain(item.domain);
      const offer = parsed ? tldOffer(tlds, parsed.tld) : null;
      const unit = offer ? (item.action === 'register' ? offer.registerCents : offer.transferCents) : null;
      if (unit === null) issues.push({ index, message: `No vendemos la extensión de ${item.domain}.` });
      lines.push({
        index,
        key,
        kind: 'domain',
        title: item.action === 'register' ? `Registro de ${item.domain}` : `Transferencia de ${item.domain}`,
        detail: item.action === 'register' ? `${item.years} año${item.years > 1 ? 's' : ''}` : 'Incluye 1 año de renovación',
        amountCents: unit === null ? 0 : item.action === 'register' ? unit * item.years : unit,
        setupCents: 0,
        pid: null,
        cycle: null,
        domain: item.domain,
      });
      return;
    }
    issues.push({ index, message: 'Línea no admitida.' });
  });
  if (items.length === 0) issues.push({ index: null, message: 'El carrito está vacío.' });
  return { lines, subtotalCents: lines.reduce((s, l) => s + l.amountCents, 0), currency, issues };
}

export interface QuoteWithTax extends Quote {
  tax: TaxEstimate;
  totalCents: number;
}

export function withTax(quote: Quote, subject: TaxSubject): QuoteWithTax {
  const tax = estimateTax(subject, quote.subtotalCents);
  return { ...quote, tax, totalCents: quote.subtotalCents + tax.taxCents };
}

// ─── pedido ──────────────────────────────────────────────────────────────────

export const PAYMENT_METHODS = {
  stripe: 'Tarjeta de crédito o débito',
  banktransfer: 'Transferencia bancaria',
  directdebit: 'Domiciliación bancaria (SEPA)',
} as const;
export type CheckoutPaymentMethod = keyof typeof PAYMENT_METHODS;

export function isPaymentMethod(value: unknown): value is CheckoutPaymentMethod {
  return typeof value === 'string' && Object.hasOwn(PAYMENT_METHODS, value);
}

/** Código EPP: lo que admiten los registradores (sin espacios ni caracteres de control). */
export const eppCodeSchema = z
  .string()
  .trim()
  .min(4, 'Escribe el código de transferencia')
  .max(64, 'El código de transferencia es demasiado largo')
  .regex(/^[\x21-\x7e]+$/, 'El código de transferencia tiene caracteres no válidos');

/**
 * Carrito → `AddOrder` de WHMCS. Los dominios se registran o transfieren con el registrador que se fija
 * después (`setDomainRegistrar`, DonDominio). Lanza CartError si falta algo (EPP de una transferencia…).
 */
export function buildOrderInput(
  items: readonly CartItem[],
  options: { clientId: number; paymentMethod: CheckoutPaymentMethod; eppCodes: Readonly<Record<string, string>>; clientIp?: string | null },
): NewOrderInput {
  const products: NonNullable<NewOrderInput['products']> = [];
  const domains: NonNullable<NewOrderInput['domains']> = [];
  for (const item of items) {
    if (item.kind === 'product') {
      if (!isSellableCycle(item.billingCycle)) throw new CartError('Hay un periodo de pago no válido.');
      products.push({ pid: item.pid, billingCycle: item.billingCycle, ...(item.domain ? { domain: item.domain } : {}) });
    } else if (item.kind === 'domain') {
      if (item.action === 'transfer') {
        const epp = eppCodeSchema.safeParse(options.eppCodes[item.domain] ?? '');
        if (!epp.success) throw new CartError(`Falta el código de transferencia de ${item.domain}.`);
        domains.push({ domain: item.domain, type: 'transfer', years: 1, eppCode: epp.data });
      } else {
        domains.push({ domain: item.domain, type: 'register', years: item.years });
      }
    } else {
      throw new CartError('Línea no admitida.');
    }
  }
  if (products.length === 0 && domains.length === 0) throw new CartError('El carrito está vacío.');
  return {
    clientId: options.clientId,
    paymentMethod: options.paymentMethod,
    ...(products.length ? { products } : {}),
    ...(domains.length ? { domains } : {}),
    ...(options.clientIp ? { clientIp: options.clientIp } : {}),
  };
}

// ─── propiedad del carrito ───────────────────────────────────────────────────

/**
 * Un carrito sin cuenta es de quien tenga la cookie; con cuenta, SOLO de esa cuenta. Si alguien cierra
 * sesión y otra persona entra en el mismo navegador, no ve ni usa el carrito (ni el pedido) del primero.
 */
export function canUseCart(cart: { accountId: string | null }, accountId: string | null): boolean {
  return cart.accountId === null || cart.accountId === accountId;
}
