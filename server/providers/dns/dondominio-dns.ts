import { ProviderError, unsupported, writesDisabled } from '../errors';
import { ddDnsListSchema, ddEmpty, ddParkingSchema, ddRedirectListSchema, DonDominioApi, type DonDominioConfig } from '../registrar/dondominio-api';
import { parsePriority, parseTtl, toFqdn, toRelativeHost } from './names';
import type { DnsCapability, DnsProvider, DnsRecord, DnsRecordType, MailForward, NewDnsRecord, WebRedirect } from './types';
import { DNS_RECORD_TYPES } from './types';

/**
 * Zona DNS en DonDominio (módulo `service` de https://dondominio.dev/es/api/docs/api/): cada dominio con
 * los DNS de DonDominio tiene un servicio (al menos el de «Redirección y Parking», `redir`) con el mismo
 * nombre que el dominio (`serviceName`).
 *  - registros: `service/dnslist`, `service/dnscreate`, `service/dnsupdate` (solo valor/TTL/prioridad),
 *    `service/dnsdelete`, `service/dnsrestore` (zona por defecto);
 *  - redirecciones web: `service/redirectlist|redirectcreate|redirectdelete` (301, 302, frame);
 *  - parking: `service/parkinggetinfo|parkingupdate`.
 *  - Redirecciones de correo: la API solo las tiene para alojamientos de correo → no se ofrecen.
 * Los nombres llegan completos (`www.ejemplo.es`) y se pasan a relativos.
 */
export const DONDOMINIO_DNS_CAPABILITIES: readonly DnsCapability[] = ['records', 'reset', 'web-redirects', 'parking'];

function isRecordType(t: string): t is DnsRecordType {
  return (DNS_RECORD_TYPES as readonly string[]).includes(t);
}

export class DonDominioDns implements DnsProvider {
  readonly kind = 'dondominio' as const;
  readonly readOnly = false;
  readonly capabilities = DONDOMINIO_DNS_CAPABILITIES;
  readonly writeEnabled: boolean;
  private readonly api: DonDominioApi;

  constructor(config: DonDominioConfig, options: { writeEnabled: boolean }) {
    this.api = new DonDominioApi(config);
    this.writeEnabled = options.writeEnabled;
  }

  async listRecords(zone: string): Promise<DnsRecord[]> {
    const z = zone.toLowerCase();
    const r = await this.api.call('service/dnslist', { serviceName: z, pageLength: 1000 }, ddDnsListSchema);
    return r.dns.flatMap(d => {
      const type = d.type.toUpperCase();
      if (!isRecordType(type)) return [];
      const host = toRelativeHost(d.name, z);
      return [{ id: d.entityID, type, host, value: d.value, ttl: parseTtl(d.ttl), priority: parsePriority(d.priority), readOnly: type === 'NS' && host === '@' }];
    });
  }

  async addRecord(zone: string, record: NewDnsRecord): Promise<{ id: string }> {
    this.assertWrite('addRecord');
    const z = zone.toLowerCase();
    const r = await this.api.call('service/dnscreate', {
      serviceName: z,
      name: toFqdn(record.host, z),
      type: record.type,
      value: record.value,
      ttl: record.ttl,
      priority: record.type === 'MX' || record.type === 'SRV' ? (record.priority ?? 10) : undefined,
    }, ddDnsListSchema);
    const id = r.dns[0]?.entityID;
    if (!id) throw new ProviderError('alta sin identificador', { provider: 'dondominio', action: 'addRecord', kind: 'invalid_response' });
    return { id };
  }

  async updateRecord(zone: string, id: string, record: NewDnsRecord): Promise<void> {
    this.assertWrite('updateRecord');
    const current = (await this.listRecords(zone)).find(r => r.id === id);
    if (!current || current.readOnly) throw new ProviderError('registro no encontrado', { provider: 'dondominio', action: 'updateRecord', kind: 'not_found' });
    // `dnsupdate` no cambia nombre ni tipo: en ese caso se borra y se vuelve a crear.
    if (current.type !== record.type || current.host !== record.host) {
      await this.addRecord(zone, record);
      await this.api.call('service/dnsdelete', { serviceName: zone.toLowerCase(), entityID: id }, ddEmpty);
      return;
    }
    await this.api.call('service/dnsupdate', {
      serviceName: zone.toLowerCase(),
      entityID: id,
      value: record.value,
      ttl: record.ttl,
      priority: record.type === 'MX' || record.type === 'SRV' ? (record.priority ?? 10) : undefined,
    }, ddEmpty);
  }

  async deleteRecord(zone: string, id: string): Promise<void> {
    this.assertWrite('deleteRecord');
    const current = (await this.listRecords(zone)).find(r => r.id === id);
    if (!current || current.readOnly) throw new ProviderError('registro no encontrado', { provider: 'dondominio', action: 'deleteRecord', kind: 'not_found' });
    await this.api.call('service/dnsdelete', { serviceName: zone.toLowerCase(), entityID: id }, ddEmpty);
  }

  async resetZone(zone: string): Promise<void> {
    this.assertWrite('resetZone');
    await this.api.call('service/dnsrestore', { serviceName: zone.toLowerCase() }, ddEmpty);
  }

  async listWebRedirects(zone: string): Promise<WebRedirect[]> {
    const r = await this.api.call('service/redirectlist', { serviceName: zone.toLowerCase(), pageLength: 1000 }, ddRedirectListSchema);
    return r.redirect.map(x => ({ id: x.entityID, source: x.origin, target: x.destination, type: String(x.type) === '302' ? 302 : String(x.type) === 'frame' ? 'frame' : 301 }));
  }

  async addWebRedirect(zone: string, redirect: Omit<WebRedirect, 'id'>): Promise<{ id: string }> {
    this.assertWrite('addWebRedirect');
    const r = await this.api.call('service/redirectcreate', { serviceName: zone.toLowerCase(), origin: redirect.source, destination: redirect.target, type: String(redirect.type) }, ddRedirectListSchema);
    const id = r.redirect[0]?.entityID;
    if (!id) throw new ProviderError('alta sin identificador', { provider: 'dondominio', action: 'addWebRedirect', kind: 'invalid_response' });
    return { id };
  }

  async deleteWebRedirect(zone: string, id: string): Promise<void> {
    this.assertWrite('deleteWebRedirect');
    const exists = (await this.listWebRedirects(zone)).some(r => r.id === id);
    if (!exists) throw new ProviderError('redirección no encontrada', { provider: 'dondominio', action: 'deleteWebRedirect', kind: 'not_found' });
    await this.api.call('service/redirectdelete', { serviceName: zone.toLowerCase(), entityID: id }, ddEmpty);
  }

  async listMailForwards(): Promise<MailForward[]> {
    throw unsupported('dondominio', 'listMailForwards');
  }

  async addMailForward(): Promise<{ id: string }> {
    throw unsupported('dondominio', 'addMailForward');
  }

  async deleteMailForward(): Promise<void> {
    throw unsupported('dondominio', 'deleteMailForward');
  }

  async getParking(zone: string): Promise<{ enabled: boolean }> {
    const r = await this.api.call('service/parkinggetinfo', { serviceName: zone.toLowerCase() }, ddParkingSchema);
    return { enabled: r.parking?.enabled ?? false };
  }

  async setParking(zone: string, enabled: boolean): Promise<void> {
    this.assertWrite('setParking');
    await this.api.call('service/parkingupdate', { serviceName: zone.toLowerCase(), enabled }, ddParkingSchema);
  }

  private assertWrite(action: string): void {
    if (!this.writeEnabled) throw writesDisabled('dondominio', action);
  }
}
