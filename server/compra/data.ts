import 'server-only';
import { cache } from 'react';
import { log } from '../log';
import { billing, newDomainRegistrar } from '../providers';
import { isProviderError } from '../providers/errors';
import type { CatalogProduct, TldPrice } from '../providers/billing/types';
import { PURCHASABLE_PIDS, purchaseName } from './catalog';
import type { ParsedDomain } from './domain';

/**
 * Lecturas de la compra: catálogo y precios de WHMCS, disponibilidad de dominios (DonDominio, con
 * `DomainWhois` de WHMCS de respaldo) y si la compra está activa. Todo pasa por el registro de proveedores.
 */

/** ¿Se puede hacer el pedido desde la web? Hace falta escribir en WHMCS (AddClient, AddOrder). */
export function checkoutEnabled(): boolean {
  return billing().writeEnabled;
}

/**
 * ¿Se puede buscar dominios, llenar el carrito y configurarlo? Solo lee WHMCS (precios) y el registrador
 * (disponibilidad) y guarda el carrito en la base de datos, así que no depende de las escrituras: basta con
 * la base de datos. El pedido (cuenta, revisión y pago) sigue detrás de `checkoutEnabled()`.
 */
export function checkoutBrowseEnabled(): boolean {
  return checkoutEnabled() || Boolean(process.env.DATABASE_URL);
}

/** Productos que se venden en la web (los que haya en WHMCS de `PURCHASABLE_PIDS`). Una lectura por petición. */
export const loadCatalog = cache(async (): Promise<CatalogProduct[]> => {
  const products = await billing().listProducts({ pids: PURCHASABLE_PIDS });
  return products.filter(p => PURCHASABLE_PIDS.includes(p.pid)).map(p => ({ ...p, name: purchaseName(p.pid, p.name) }));
});

export const loadTldPricing = cache(async (): Promise<TldPrice[]> => billing().listTldPricing());

export type Availability = 'available' | 'unavailable' | 'premium' | 'unknown';

export interface DomainCheck {
  domain: string;
  tld: string;
  availability: Availability;
}

/**
 * Disponibilidad de varios dominios. Primero DonDominio (`domain/check`, el registrador de los dominios
 * nuevos); si no está configurado o falla, `DomainWhois` de WHMCS uno a uno.
 */
export async function checkDomains(domains: readonly ParsedDomain[]): Promise<{ results: DomainCheck[]; source: 'dondominio' | 'whmcs' }> {
  if (domains.length === 0) return { results: [], source: 'dondominio' };
  try {
    const found = await newDomainRegistrar().checkAvailability(domains.map(d => d.domain));
    const results = domains.map(d => {
      const r = found.find(x => x.domain.toLowerCase() === d.domain);
      const availability: Availability = !r ? 'unknown' : r.premium ? 'premium' : r.available ? 'available' : 'unavailable';
      return { domain: d.domain, tld: d.tld, availability };
    });
    return { results, source: 'dondominio' };
  } catch (error) {
    log.warn('compra.disponibilidad_dondominio', { kind: isProviderError(error) ? error.kind : 'unknown' });
  }
  const results = await Promise.all(
    domains.map(async d => {
      try {
        const r = await billing().checkDomainAvailability(d.domain);
        return { domain: d.domain, tld: d.tld, availability: r.status satisfies Availability };
      } catch (error) {
        log.warn('compra.disponibilidad_whmcs', { kind: isProviderError(error) ? error.kind : 'unknown' });
        return { domain: d.domain, tld: d.tld, availability: 'unknown' as const };
      }
    }),
  );
  return { results, source: 'whmcs' };
}
