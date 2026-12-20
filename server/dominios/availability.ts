import 'server-only';
import { log } from '../log';
import { billing, newDomainRegistrar } from '../providers';
import { isProviderError } from '../providers/errors';
import type { TldPrice } from '../providers/billing/types';
import { normaliseDomainName } from './validation';

/**
 * Disponibilidad y precios de dominios NUEVOS (registro y transferencia). Lo usan /panel/dominios/registrar/,
 * /panel/dominios/transferir/ y la compra (área «compra»: importar de aquí, no llamar a los proveedores).
 *
 *  - Disponibilidad: DonDominio (`domain/check`, `domain/checkfortransfer`) por `newDomainRegistrar()`.
 *    Si DonDominio no está configurado, se usa `DomainWhois` de WHMCS (permitido en la credencial actual).
 *  - Precio de VENTA: `GetTLDPricing` de WHMCS (el de DonDominio es nuestro coste y nunca se enseña).
 *  - Quien llama aplica el límite `domainCheck` (por IP o por cuenta): aquí no se sabe quién pregunta.
 */

export const SUGGESTED_TLDS = ['.es', '.com', '.net', '.org', '.eu', '.pro'] as const;
const MAX_RESULTS = 8;

export interface DomainOffer {
  domain: string;
  tld: string;
  /** null = no se ha podido saber. */
  available: boolean | null;
  premium: boolean;
  registerCents: number | null;
  renewCents: number | null;
  transferCents: number | null;
  currency: string;
  /** Explicación para el cliente cuando no se puede registrar. */
  note: string | null;
}

let priceCache: { at: number; source: string; prices: TldPrice[] } | null = null;

/** Precios de venta por TLD (WHMCS), con caché de 10 minutos en el proceso. */
export async function tldPrices(): Promise<TldPrice[]> {
  const b = billing();
  if (priceCache && priceCache.source === b.source && Date.now() - priceCache.at < 10 * 60_000) return priceCache.prices;
  const prices = await b.listTldPricing();
  priceCache = { at: Date.now(), source: b.source, prices };
  return prices;
}

export function tldOf(domain: string): string {
  const i = domain.indexOf('.');
  return i === -1 ? '' : domain.slice(i);
}

/** Lo que escribe el cliente → nombres a consultar. Sin extensión: las sugeridas que vendemos. */
export function candidatesFor(query: string, sellable: readonly string[]): string[] {
  const raw = query.trim().toLowerCase().replace(/^[a-z]+:\/\//, '').replace(/^www\./, '').replace(/[/?#].*$/, '');
  if (raw === '') return [];
  const hasTld = raw.includes('.');
  const label = hasTld ? raw.slice(0, raw.indexOf('.')) : raw;
  const exact = hasTld ? normaliseDomainName(raw) : null;
  const out: string[] = [];
  if (exact) out.push(exact);
  const labelAscii = normaliseDomainName(`${label}.com`)?.slice(0, -4);
  if (labelAscii) {
    for (const tld of SUGGESTED_TLDS.filter(t => sellable.length === 0 || sellable.includes(t))) {
      const d = `${labelAscii}${tld}`;
      if (!out.includes(d)) out.push(d);
    }
  }
  return out.slice(0, MAX_RESULTS);
}

function priceFor(prices: readonly TldPrice[], tld: string): TldPrice | undefined {
  return prices.find(p => p.tld.toLowerCase() === tld.toLowerCase());
}

/** Busca un nombre (con o sin extensión) y devuelve ofertas con el precio de venta. */
export async function searchDomains(query: string): Promise<{ offers: DomainOffer[]; source: 'registrar' | 'whmcs' }> {
  let prices: TldPrice[] = [];
  try {
    prices = await tldPrices();
  } catch (error) {
    log.warn('dominios.prices_failed', { kind: isProviderError(error) ? error.kind : 'error' });
  }
  const sellable = prices.filter(p => p.registerCents !== null).map(p => p.tld.toLowerCase());
  const names = candidatesFor(query, sellable);
  if (names.length === 0) return { offers: [], source: 'registrar' };

  let source: 'registrar' | 'whmcs' = 'registrar';
  let results: { domain: string; available: boolean | null; premium: boolean }[];
  try {
    const found = await newDomainRegistrar().checkAvailability(names);
    // Un dominio que DonDominio no pudo comprobar no viene en la respuesta: sale «sin dato», no desaparece.
    results = names.map(d => {
      const r = found.find(x => x.domain.toLowerCase() === d.toLowerCase());
      return r ? { domain: d, available: r.available, premium: r.premium } : { domain: d, available: null, premium: false };
    });
  } catch (error) {
    // Cualquier fallo de DonDominio (sin configurar, IP no autorizada, reenviador caído, tiempo agotado…)
    // cae a WHMCS: el cliente siempre ve un resultado y no una búsqueda rota.
    log.warn('dominios.registrar_check_failed', { kind: isProviderError(error) ? error.kind : 'error' });
    source = 'whmcs';
    results = [];
    for (const d of names) {
      try {
        const r = await billing().checkDomainAvailability(d);
        results.push({ domain: d, available: r.status === 'unknown' ? null : r.status === 'available', premium: false });
      } catch {
        results.push({ domain: d, available: null, premium: false });
      }
    }
  }

  const offers = results.map(r => {
    const tld = tldOf(r.domain);
    const p = priceFor(prices, tld);
    const sold = !!p && p.registerCents !== null;
    const note = !sold
      ? 'Esta extensión no la vendemos desde el panel. Abre un ticket y te ayudamos.'
      : r.premium
        ? 'Dominio premium: tiene un precio especial. Abre un ticket y te damos presupuesto.'
        : r.available === null
          ? 'No hemos podido comprobarlo ahora mismo.'
          : r.available
            ? null
            : 'Ya está registrado. Si es tuyo, puedes transferirlo.';
    return {
      domain: r.domain,
      tld,
      available: sold && !r.premium ? r.available : false,
      premium: r.premium,
      registerCents: p?.registerCents ?? null,
      renewCents: p?.renewCents ?? null,
      transferCents: p?.transferCents ?? null,
      currency: p?.currency ?? 'EUR',
      note,
    } satisfies DomainOffer;
  });
  return { offers, source };
}

export interface TransferOffer {
  domain: string;
  /** `ok` se puede pedir; `not-registered` no existe (hay que registrarlo); `blocked` no se puede ahora; `unknown` sin dato. */
  status: 'ok' | 'not-registered' | 'blocked' | 'unknown' | 'not-sold';
  transferCents: number | null;
  currency: string;
  note: string | null;
}

/** Comprueba si un dominio de otro proveedor se puede traer a Cloudin (DonDominio, o WHMCS como respaldo). */
export async function checkTransfer(rawDomain: string): Promise<TransferOffer | null> {
  const domain = normaliseDomainName(rawDomain);
  if (!domain) return null;
  let prices: TldPrice[] = [];
  try {
    prices = await tldPrices();
  } catch {
    prices = [];
  }
  const p = priceFor(prices, tldOf(domain));
  const base = { domain, transferCents: p?.transferCents ?? null, currency: p?.currency ?? 'EUR' };
  if (!p || p.transferCents === null) return { ...base, status: 'not-sold', note: 'Esta extensión no la transferimos desde el panel. Abre un ticket y lo vemos.' };

  const registrar = newDomainRegistrar();
  try {
    if (!registrar.checkTransfer) throw new Error('sin checkTransfer');
    const r = await registrar.checkTransfer(domain);
    if (r.transferable) return { ...base, status: 'ok', note: null };
    const availability = await registrar.checkAvailability([domain]).catch(() => []);
    if (availability[0]?.available) return { ...base, status: 'not-registered', note: 'Este dominio está libre: no hay nada que transferir, puedes registrarlo.' };
    return { ...base, status: 'blocked', note: 'Ahora mismo no se puede transferir. Suele ser porque está bloqueado en tu proveedor actual o porque se registró o transfirió hace menos de 60 días.' };
  } catch (error) {
    log.warn('dominios.registrar_transfer_check_failed', { kind: isProviderError(error) ? error.kind : 'error' });
  }
  // Respaldo: WHMCS DomainWhois solo dice si está registrado.
  try {
    const r = await billing().checkDomainAvailability(domain);
    if (r.status === 'available') return { ...base, status: 'not-registered', note: 'Este dominio está libre: no hay nada que transferir, puedes registrarlo.' };
    if (r.status === 'unavailable') return { ...base, status: 'ok', note: 'Comprobaremos el bloqueo y el código de autorización al tramitarla.' };
  } catch {
    // sin dato
  }
  return { ...base, status: 'unknown', note: 'No hemos podido comprobarlo ahora mismo. Puedes pedirla igualmente.' };
}

/**
 * Enlace a la compra con el dominio elegido (el carrito es del área «compra»).
 * Contrato: `/comprar/?dominio=<nombre ASCII>&tipo=registro|transferencia[&anos=N]`.
 * El código de transferencia NUNCA va en la URL: lo pide la compra.
 */
export function checkoutHref(input: { domain: string; kind: 'register' | 'transfer'; years?: number }): string {
  const q = new URLSearchParams({ dominio: input.domain, tipo: input.kind === 'register' ? 'registro' : 'transferencia' });
  if (input.years && input.years > 1) q.set('anos', String(input.years));
  return `/comprar/?${q.toString()}`;
}
