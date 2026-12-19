import 'server-only';
import { cache } from 'react';
import { log } from '../log';
import { orNotFound, requireOwnedDomainByName } from '../guards/ownership';
import type { PanelContext } from '../panel/context';
import { billing, registrarFor } from '../providers';
import type { Domain } from '../providers/billing/types';
import { resolveDnsKind } from '../providers/dns/resolve';
import type { DnsKind } from '../providers/dns/types';
import { customerMessageOf, isProviderError } from '../providers/errors';
import type { RegistrarResolution } from '../providers/registrar/resolve';
import type { RegistrarDomainInfo, RegistrarProvider } from '../providers/registrar/types';
import { registrarFromWhmcs } from '../providers/registrar/resolve';
import { resolveZone } from './zone';

export type { ZoneContext } from './zone';

/**
 * Cargas de datos de las páginas del área «dominios». Siempre: contexto → guarda → proveedor.
 * Cada sección devuelve `Loaded<T>` para que una caída de un proveedor no tumbe la ficha entera.
 */

export type Loaded<T> = { ok: true; data: T } | { ok: false; message: string; kind: string };

export async function attempt<T>(what: string, fn: () => Promise<T>): Promise<Loaded<T>> {
  try {
    return { ok: true, data: await fn() };
  } catch (error) {
    const kind = isProviderError(error) ? error.kind : 'error';
    if (!isProviderError(error) || !['not_configured', 'permission_denied', 'unsupported', 'writes_disabled'].includes(error.kind)) {
      log.warn('dominios.load_failed', { what, kind, detail: isProviderError(error) ? error.detail : undefined });
    }
    return { ok: false, message: customerMessageOf(error), kind };
  }
}

// ─── lista ───────────────────────────────────────────────────────────────────

export interface DomainRow {
  domain: Domain;
  registrarLabel: string;
  dnsKind: DnsKind;
}

export async function loadDomainList(ctx: PanelContext): Promise<Loaded<DomainRow[]>> {
  return attempt('list', async () => {
    const domains = (await billing().listDomains(ctx.clientId)).filter(d => d.clientId === ctx.clientId);
    return domains
      .sort((a, b) => (a.expiryDate ?? '9999').localeCompare(b.expiryDate ?? '9999'))
      .map(d => {
        const r = registrarFromWhmcs(d.registrar);
        return {
          domain: d,
          // En la lista no se consulta a los registradores (serían cientos de llamadas): lo dice WHMCS.
          registrarLabel: r === 'dondominio' ? 'DonDominio' : r === 'dinahosting' ? 'dinahosting' : r === 'whmcs-registrar' ? (d.registrar ?? 'Otro') : 'Sin asignar',
          dnsKind: resolveDnsKind(d.nameservers).kind,
        };
      });
  });
}

// ─── ficha ───────────────────────────────────────────────────────────────────

export interface DomainDetail {
  domain: Domain;
  registrar: { provider: RegistrarProvider | null; resolution: RegistrarResolution };
  info: Loaded<RegistrarDomainInfo> | null;
}

/** Dominio del cliente (404 si no es suyo) + registrador + datos del registrador. Una vez por petición. */
export const loadDomainDetail = cache(async (ctx: PanelContext, rawName: string): Promise<DomainDetail> => {
  const domain = await orNotFound(requireOwnedDomainByName(ctx, rawName));
  const registrar = await registrarFor(domain).catch((): DomainDetail['registrar'] => ({ provider: null, resolution: { kind: 'unknown', message: '' } }));
  const info = registrar.provider ? await attempt('info', () => registrar.provider!.getInfo(domain.domain)) : null;
  return { domain, registrar, info };
});

/** Proveedor de la zona (una vez por petición). Ver ./zone.ts. */
export const zoneFor = cache(resolveZone);

/** Nombre de la URL (`/panel/dominios/<dominio>/`) → texto limpio para la página (sin validar: lo valida el guarda). */
export function routeName(raw: string): string {
  try {
    return decodeURIComponent(raw).toLowerCase();
  } catch {
    return raw.toLowerCase();
  }
}
