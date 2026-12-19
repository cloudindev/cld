import { notConfiguredProvider } from '../stub';
import type { DnsProvider } from '../dns/types';
import { PleskHosting } from './plesk-client';
import type { PleskServer } from './plesk-config';
import { PLESK_DNS_CAPABILITIES, PleskDns } from './plesk-dns';
import type { PleskLogger } from './plesk-transport';
import type { HostingProvider } from './types';

/**
 * Plesk (varios servidores): fábricas del cliente real. Área webcloud (docs/panel/areas.md).
 *
 *  - `plesk-config.ts`: PLESK_SERVERS, servidor de un servicio de WHMCS y lista blanca de la CLI.
 *  - `plesk-transport.ts`: REST /api/v2, XML agent.php y CLI por REST, con la clave del servidor.
 *  - `plesk-client.ts`: `HostingProvider` real, limitado a la suscripción de cada servicio.
 *  - `plesk-dns.ts`: `DnsProvider` de las zonas de Plesk (lo usa el área de Dominios).
 *
 * Sin servidores configurados, cada método responde «no configurado» sin llamar a nada.
 */

export { buildPleskCliCall, findPleskServer, parsePleskServers, PLESK_CLI_ALLOWLIST, PLESK_EXTENSION_EXEC_ALLOWLIST, PleskCliRejected, pleskServerSchema } from './plesk-config';
export type { PleskServer } from './plesk-config';

export interface PleskFactoryOptions {
  servers: PleskServer[];
  writeEnabled: boolean;
  fetchImpl?: typeof fetch;
  logger?: PleskLogger;
}

export function createPleskHosting(options: PleskFactoryOptions): HostingProvider {
  if (options.servers.length === 0) return notConfiguredProvider<HostingProvider>('plesk', { name: 'plesk', writeEnabled: options.writeEnabled }, 'faltan PLESK_SERVERS');
  return new PleskHosting(options);
}

/** DNS de Plesk para `dns('plesk')` (zonas con servidores DNS ns*.cloudinhosting.com). */
export function createPleskDns(options: PleskFactoryOptions): DnsProvider {
  if (options.servers.length === 0) {
    return notConfiguredProvider<DnsProvider>('plesk', { kind: 'plesk', readOnly: false, writeEnabled: options.writeEnabled, capabilities: PLESK_DNS_CAPABILITIES }, 'faltan PLESK_SERVERS');
  }
  return new PleskDns(options);
}
