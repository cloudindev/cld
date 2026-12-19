import { notConfiguredProvider } from '../stub';
import type { DnsCapability, DnsKind, DnsProvider } from './types';

/**
 * Clientes reales de DNS. ESTADO: esqueletos; los implementa el agente de Dominios:
 *  - plesk: REST `/api/v2/dns/records?domain=` del servidor de la suscripción del dominio
 *    (mismo PLESK_SERVERS); redirecciones por `site` o XML `dns`.
 *  - dondominio: `domain/dnsgetinfo|dnscreate|dnsupdate|dnsdelete` (+ `domain/update` para parking).
 *  - dinahosting: `Domain_Zone_*`, `Domain_Forward_*`, `Domain_MailForward_*`.
 *  - external: lectura por DNS público (`node:dns/promises` con resolvers fijos), nunca escritura.
 */
const CAPS: Record<DnsKind, readonly DnsCapability[]> = {
  plesk: ['records', 'reset', 'web-redirects', 'mail-forwards'],
  dondominio: ['records', 'reset', 'web-redirects', 'parking'],
  dinahosting: ['records', 'reset', 'web-redirects', 'mail-forwards', 'parking'],
  external: ['records'],
};

export function createRealDns(kind: DnsKind, options: { writeEnabled: boolean; why: string }): DnsProvider {
  const provider = kind === 'external' ? 'dns' : kind;
  return notConfiguredProvider<DnsProvider>(provider, { kind, readOnly: kind === 'external', writeEnabled: options.writeEnabled && kind !== 'external', capabilities: CAPS[kind] }, options.why);
}

export { CAPS as DNS_CAPABILITIES };
