import { env } from '../../env';
import { log } from '../../log';
import { createPleskDns, parsePleskServers } from '../hosting/plesk';
import { dinahostingConfigFromEnv } from '../registrar/dinahosting';
import { donDominioConfigFromEnv } from '../registrar/dondominio';
import { registrarApiLive } from '../registrar/form-transport';
import { notConfiguredProvider } from '../stub';
import { DINAHOSTING_DNS_CAPABILITIES, DinahostingDns } from './dinahosting-dns';
import { DONDOMINIO_DNS_CAPABILITIES, DonDominioDns } from './dondominio-dns';
import { PLESK_DNS_CAPABILITIES } from './plesk-dns';
import { EXTERNAL_DNS_CAPABILITIES, PublicDns } from './public-dns';
import type { DnsCapability, DnsKind, DnsProvider } from './types';

/**
 * Clientes reales de DNS (área «dominios»):
 *  - plesk: el cliente de Web Cloud (hosting/plesk-dns.ts), con PLESK_SERVERS; el registro lo crea con su logger;
 *  - dondominio: módulo `service` de DonDominio (dondominio-dns.ts);
 *  - dinahosting: `Domain_Zone_*`, `Domain_Redirection_*`, `Domain_Parking_*` (dinahosting-dns.ts);
 *  - external: DNS público, solo lectura (public-dns.ts). Funciona sin credenciales.
 * Los de los registradores, además de credenciales, necesitan REGISTRAR_API_LIVE=true.
 */
const CAPS: Record<DnsKind, readonly DnsCapability[]> = {
  plesk: PLESK_DNS_CAPABILITIES,
  dondominio: DONDOMINIO_DNS_CAPABILITIES,
  dinahosting: DINAHOSTING_DNS_CAPABILITIES,
  external: EXTERNAL_DNS_CAPABILITIES,
};

export function createRealDns(kind: DnsKind, options: { writeEnabled: boolean; why: string }): DnsProvider {
  const notConfigured = (why: string) =>
    notConfiguredProvider<DnsProvider>(kind === 'external' ? 'dns' : kind, { kind, readOnly: kind === 'external', writeEnabled: options.writeEnabled && kind !== 'external', capabilities: CAPS[kind] }, why);

  if (kind === 'external') return new PublicDns();

  if (kind === 'plesk') {
    let servers: ReturnType<typeof parsePleskServers> = [];
    try {
      servers = parsePleskServers(env().PLESK_SERVERS);
    } catch (error) {
      log.error('plesk_dns.config', { message: error instanceof Error ? error.message : 'error' });
    }
    return servers.length === 0 ? notConfigured('faltan PLESK_SERVERS') : createPleskDns({ servers, writeEnabled: options.writeEnabled });
  }

  if (!registrarApiLive()) return notConfigured('REGISTRAR_API_LIVE apagado');
  if (kind === 'dondominio') {
    const config = donDominioConfigFromEnv();
    return config ? new DonDominioDns(config, { writeEnabled: options.writeEnabled }) : notConfigured('faltan DONDOMINIO_API_USER / DONDOMINIO_API_PASSWORD');
  }
  const config = dinahostingConfigFromEnv();
  return config ? new DinahostingDns(config, { writeEnabled: options.writeEnabled }) : notConfigured('faltan DINAHOSTING_USER / DINAHOSTING_PASSWORD');
}

export { CAPS as DNS_CAPABILITIES };
