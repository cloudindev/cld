import { z } from 'zod';
import { ProviderError, unsupported, writesDisabled } from '../errors';
import { dhAny, DinahostingApi, type DinahostingConfig } from '../registrar/dinahosting-api';
import { privacyFrom } from '../registrar/dinahosting';
import { decodeRecordKey, encodeRecordKey, parsePriority, toRelativeHost } from './names';
import type { DnsCapability, DnsProvider, DnsRecord, MailForward, NewDnsRecord, WebRedirect } from './types';

/**
 * Zona DNS en dinahosting (https://dinahosting.com/api/documentation, comandos `Domain_Zone_*`,
 * `Domain_Redirection_*` y `Domain_Parking_*`).
 *  - La API no da ids de registro: el id del panel es la clave codificada (tipo, nombre, valor…) con la
 *    que se borra (`Domain_Zone_DeleteType*`). Cambiar un registro = borrar y volver a crear.
 *  - Tipos: A, AAAA, CNAME, MX, TXT y SRV (con la lista cerrada de servicios de dinahosting). CAA: no.
 *  - Sin «zona por defecto» en la API: restaurar no se ofrece. Sin redirecciones de correo por dominio.
 *  - Parking: se puede activar (`Domain_Parking_Set`); se desactiva cambiando los servidores DNS.
 */
export const DINAHOSTING_DNS_CAPABILITIES: readonly DnsCapability[] = ['records', 'web-redirects', 'parking'];
export const DINAHOSTING_RECORD_TYPES = ['A', 'AAAA', 'CNAME', 'MX', 'TXT', 'SRV'] as const;
export const DINAHOSTING_SRV_SERVICES = ['http', 'ftp', 'scp', 'https', 'tftpd', 'smtp', 'imap', 'pop3', 'imaps', 'pop3s', 'named', 'ldap', 'ssh', 'dhcp', 'radius', 'sip', 'sipfederationtls', 'xmpp-server', 'xmpp-client', 'jabber', 'autodiscover', 'sipinternaltls'] as const;
const MX_PRIORITIES = [1, 5, 10, 15, 20, 25, 30, 40, 50];

const rowsSchema = z.union([z.array(z.record(z.unknown())), z.record(z.record(z.unknown())).transform(o => Object.values(o))]).catch([]);

function str(row: Record<string, unknown>, ...keys: string[]): string | null {
  for (const k of keys) {
    const v = row[k];
    if (typeof v === 'string' && v.trim() !== '') return v.trim();
    if (typeof v === 'number') return String(v);
  }
  return null;
}

/** Una fila de `Domain_Zone_GetAll` → registro del panel (o null si es de un tipo que no se gestiona). */
export function dinahostingRowToRecord(row: Record<string, unknown>, zone: string): DnsRecord | null {
  const type = (str(row, 'type', 'zoneType') ?? '').toUpperCase();
  const rawHost = str(row, 'hostname', 'host', 'name') ?? '@';
  const host = toRelativeHost(rawHost, zone);
  if (type === 'A' || type === 'AAAA') {
    const value = str(row, 'ip', 'address', 'value', 'destination');
    return value ? { id: encodeRecordKey({ t: type, h: host, v: value }), type, host, value, ttl: 3600, priority: null } : null;
  }
  if (type === 'CNAME') {
    const value = str(row, 'destinationHostname', 'destination', 'value', 'address');
    return value ? { id: encodeRecordKey({ t: type, h: host, v: value }), type, host, value, ttl: 3600, priority: null } : null;
  }
  if (type === 'MX') {
    const value = str(row, 'address', 'value', 'destination', 'server');
    const priority = parsePriority(row.priority) ?? 10;
    return value ? { id: encodeRecordKey({ t: type, h: host, v: value }), type, host, value, ttl: 3600, priority } : null;
  }
  if (type === 'TXT' || type === 'SPF') {
    const value = str(row, 'text', 'value', 'destination');
    return value ? { id: encodeRecordKey({ t: 'TXT', h: host, v: value }), type: 'TXT', host, value, ttl: 3600, priority: null } : null;
  }
  if (type === 'SRV') {
    const service = str(row, 'service');
    const protocol = str(row, 'protocol');
    const target = str(row, 'destination', 'value', 'target');
    const priority = parsePriority(row.priority) ?? 0;
    const weight = parsePriority(row.weight) ?? 0;
    const port = parsePriority(row.port) ?? 0;
    if (!service || !protocol || !target) return null;
    const srvHost = `_${service}._${protocol}${host === '@' ? '' : `.${host}`}`;
    return { id: encodeRecordKey({ t: 'SRV', s: service, p: protocol, pr: priority, w: weight, po: port, d: target }), type: 'SRV', host: srvHost, value: `${weight} ${port} ${target}`, ttl: 3600, priority };
  }
  return null;
}

/** `_sip._tls` → { service: 'sip', protocol: 'tls' } si dinahosting lo admite. */
export function parseSrvHost(host: string): { service: string; protocol: string } | null {
  const m = /^_([a-z0-9-]+)\._(tcp|udp|tls)$/i.exec(host.trim());
  if (!m) return null;
  const service = m[1]!.toLowerCase();
  if (!(DINAHOSTING_SRV_SERVICES as readonly string[]).includes(service)) return null;
  return { service, protocol: m[2]!.toLowerCase() };
}

function hostParam(host: string): string {
  return host === '@' ? '' : host;
}

export class DinahostingDns implements DnsProvider {
  readonly kind = 'dinahosting' as const;
  readonly readOnly = false;
  readonly capabilities = DINAHOSTING_DNS_CAPABILITIES;
  readonly writeEnabled: boolean;
  private readonly api: DinahostingApi;

  constructor(config: DinahostingConfig, options: { writeEnabled: boolean }) {
    this.api = new DinahostingApi(config);
    this.writeEnabled = options.writeEnabled;
  }

  async listRecords(zone: string): Promise<DnsRecord[]> {
    const zn = zone.toLowerCase();
    const rows = await this.api.call('Domain_Zone_GetAll', { domain: zn }, rowsSchema);
    const records = rows.map(r => dinahostingRowToRecord(r, zn)).filter((r): r is DnsRecord => r !== null);
    // Los NS del apex los fija el registrador (pestaña «Servidores DNS»).
    const ns = await this.api.call('Domain_Dnss_Get', { domain: zn }, z.array(z.string()).catch([])).catch(() => [] as string[]);
    return [...ns.map(v => ({ id: encodeRecordKey({ t: 'NS', v }), type: 'NS' as const, host: '@', value: v, ttl: 3600, priority: null, readOnly: true })), ...records];
  }

  async addRecord(zone: string, record: NewDnsRecord): Promise<{ id: string }> {
    this.assertWrite('addRecord');
    const zn = zone.toLowerCase();
    const host = hostParam(record.host);
    switch (record.type) {
      case 'A':
        await this.api.call('Domain_Zone_AddTypeA', { domain: zn, hostname: host, ip: record.value }, dhAny);
        break;
      case 'AAAA':
        await this.api.call('Domain_Zone_AddTypeAAAA', { domain: zn, hostname: host, ip: record.value }, dhAny);
        break;
      case 'CNAME':
        await this.api.call('Domain_Zone_AddTypeCname', { domain: zn, hostname: host, destinationHostname: record.value }, dhAny);
        break;
      case 'MX': {
        const priority = MX_PRIORITIES.reduce((best, p) => (Math.abs(p - (record.priority ?? 10)) < Math.abs(best - (record.priority ?? 10)) ? p : best), 10);
        await this.api.call('Domain_Zone_AddTypeMX', { domain: zn, host, priority, value: record.value }, dhAny);
        break;
      }
      case 'TXT':
        await this.api.call('Domain_Zone_AddTypeTXT', { domain: zn, hostname: host, text: record.value }, dhAny);
        break;
      case 'SRV': {
        const srv = parseSrvHost(record.host);
        const [weight, port, ...rest] = record.value.trim().split(/\s+/);
        if (!srv || !weight || !port || rest.length !== 1) throw unsupported('dinahosting', 'addRecord:SRV');
        await this.api.call('Domain_Zone_AddTypeSRV', { domain: zn, service: srv.service, protocol: srv.protocol, priority: record.priority ?? 0, weight, port, destination: rest[0] }, dhAny);
        break;
      }
      default:
        throw unsupported('dinahosting', `addRecord:${record.type}`);
    }
    return { id: encodeRecordKey({ t: record.type, h: record.host, v: record.value }) };
  }

  async updateRecord(zone: string, id: string, record: NewDnsRecord): Promise<void> {
    this.assertWrite('updateRecord');
    await this.deleteRecord(zone, id);
    await this.addRecord(zone, record);
  }

  async deleteRecord(zone: string, id: string): Promise<void> {
    this.assertWrite('deleteRecord');
    const zn = zone.toLowerCase();
    // Solo se borra lo que hoy está en la zona (el id podría venir manipulado).
    const current = (await this.listRecords(zn)).find(r => r.id === id);
    const key = decodeRecordKey(id);
    if (!current || current.readOnly || !key) throw new ProviderError('registro no encontrado', { provider: 'dinahosting', action: 'deleteRecord', kind: 'not_found' });
    const host = hostParam(current.host);
    switch (current.type) {
      case 'A':
        return void (await this.api.call('Domain_Zone_DeleteTypeA', { domain: zn, hostname: host, ip: current.value }, dhAny));
      case 'AAAA':
        return void (await this.api.call('Domain_Zone_DeleteTypeAAAA', { domain: zn, hostname: host, ip: current.value }, dhAny));
      case 'CNAME':
        return void (await this.api.call('Domain_Zone_DeleteTypeCname', { domain: zn, hostname: host }, dhAny));
      case 'MX':
        return void (await this.api.call('Domain_Zone_DeleteTypeMX', { domain: zn, host, address: current.value }, dhAny));
      case 'TXT':
        return void (await this.api.call('Domain_Zone_DeleteTypeTXT', { domain: zn, hostname: host, value: current.value }, dhAny));
      case 'SRV':
        return void (await this.api.call('Domain_Zone_DeleteTypeSRV', { domain: zn, service: key.s ?? '', protocol: key.p ?? '', priority: key.pr ?? 0, weight: key.w ?? 0, port: key.po ?? 0, destination: key.d ?? '' }, dhAny));
      default:
        throw unsupported('dinahosting', `deleteRecord:${current.type}`);
    }
  }

  async resetZone(): Promise<void> {
    throw unsupported('dinahosting', 'resetZone');
  }

  async listWebRedirects(zone: string): Promise<WebRedirect[]> {
    const rows = await this.api.call('Domain_Redirection_GetAll', { domain: zone.toLowerCase() }, rowsSchema);
    return rows.flatMap(r => {
      const target = str(r, 'url', 'destination', 'destinationUrl', 'value');
      if (!target) return [];
      const host = toRelativeHost(str(r, 'host', 'hostname', 'subdomain') ?? '@', zone);
      const t = (str(r, 'type') ?? '').toLowerCase();
      const type: WebRedirect['type'] = t.includes('frame') ? 'frame' : t.includes('301') ? 301 : 302;
      return [{ id: host, source: host, target, type }];
    });
  }

  async addWebRedirect(zone: string, redirect: Omit<WebRedirect, 'id'>): Promise<{ id: string }> {
    this.assertWrite('addWebRedirect');
    const zn = zone.toLowerCase();
    const host = toRelativeHost(redirect.source, zn);
    if (redirect.type === 'frame') {
      if (host !== '@') throw unsupported('dinahosting', 'addWebRedirect:frame-subdomain');
      await this.api.call('Domain_Redirection_SetFrame', { domain: zn, url: redirect.target }, dhAny);
    } else {
      await this.api.call(redirect.type === 301 ? 'Domain_Redirection_Set301' : 'Domain_Redirection_SetStd', { domain: zn, url: redirect.target, host: hostParam(host) }, dhAny);
    }
    return { id: host };
  }

  async deleteWebRedirect(zone: string, id: string): Promise<void> {
    this.assertWrite('deleteWebRedirect');
    const exists = (await this.listWebRedirects(zone)).some(r => r.id === id);
    if (!exists) throw new ProviderError('redirección no encontrada', { provider: 'dinahosting', action: 'deleteWebRedirect', kind: 'not_found' });
    await this.api.call('Domain_Redirection_Delete', { domain: zone.toLowerCase(), subdomain: id }, dhAny);
  }

  async listMailForwards(): Promise<MailForward[]> {
    throw unsupported('dinahosting', 'listMailForwards');
  }

  async addMailForward(): Promise<{ id: string }> {
    throw unsupported('dinahosting', 'addMailForward');
  }

  async deleteMailForward(): Promise<void> {
    throw unsupported('dinahosting', 'deleteMailForward');
  }

  async getParking(zone: string): Promise<{ enabled: boolean }> {
    const data = await this.api.call('Domain_Parking_Get', { domain: zone.toLowerCase() }, dhAny);
    return { enabled: privacyFrom(data) ?? false };
  }

  async setParking(zone: string, enabled: boolean): Promise<void> {
    this.assertWrite('setParking');
    if (!enabled) throw unsupported('dinahosting', 'setParking:off');
    await this.api.call('Domain_Parking_Set', { domain: zone.toLowerCase() }, dhAny);
  }

  private assertWrite(action: string): void {
    if (!this.writeEnabled) throw writesDisabled('dinahosting', action);
  }
}
