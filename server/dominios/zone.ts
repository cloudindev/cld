import 'server-only';
import { env, isMocked } from '../env';
import { isManageableDomainStatus } from '../guards/ownership-core';
import { dnsFor } from '../providers';
import type { Domain } from '../providers/billing/types';
import type { DnsResolution } from '../providers/dns/resolve';
import { lookupNameservers } from '../providers/dns/public-dns';
import type { DnsProvider } from '../providers/dns/types';

export interface ZoneContext {
  provider: DnsProvider;
  resolution: DnsResolution;
  nameservers: string[];
  /** De dónde salen los NS: DNS público (proveedores reales) o WHMCS/registrador (simulado o sin respuesta). */
  source: 'public' | 'whmcs';
}

/**
 * Proveedor de la zona de un dominio YA comprobado por el guarda. Con proveedores reales manda lo que dice
 * el DNS público (los NS guardados en WHMCS pueden estar desfasados); en el simulado, los de WHMCS (los
 * dominios de la demo no existen en internet).
 */
export async function resolveZone(domain: Domain): Promise<ZoneContext> {
  const mocked = env().USE_MOCK_PROVIDERS || isMocked('plesk');
  // Un dominio no activo no se consulta (dnsFor lo deja en solo lectura); tampoco el DNS público.
  const live = mocked || !isManageableDomainStatus(domain.status) ? [] : await lookupNameservers(domain.domain);
  const { provider, resolution, nameservers } = await dnsFor(live.length > 0 ? { ...domain, nameservers: live } : domain);
  return { provider, resolution, nameservers, source: live.length > 0 ? 'public' : 'whmcs' };
}
