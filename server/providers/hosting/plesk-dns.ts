import { z } from 'zod';
import { notConfigured, ProviderError, unsupported, writesDisabled } from '../errors';
import type { DnsCapability, DnsProvider, DnsRecord, MailForward, NewDnsRecord, WebRedirect } from '../dns/types';
import { toRelativeHost } from '../dns/names';
import { pleskToRecord, recordToPlesk } from '../dns/plesk-dns';
import type { PleskServer } from './plesk-config';
import { PleskTransport, xmlOk, type PleskLogger } from './plesk-transport';
import { packet, textAt, xml } from './plesk-xml';

/**
 * DNS de Plesk (dominios con servidores DNS `ns*.cloudinhosting.com`), con la interfaz `DnsProvider`
 * que usa el área de Dominios (`dnsFor(domain)`).
 *
 * La zona vive en el servidor Plesk que aloja el dominio. Como `DnsProvider` solo recibe el nombre de la
 * zona, se busca en los servidores de PLESK_SERVERS (`GET /api/v2/domains?name=`) y se recuerda unos
 * minutos. El dominio llega SIEMPRE de un `Domain` que el guarda de propiedad ya ha comprobado.
 *
 * REST /api/v2/dns/records (docs Plesk REST: GET y POST `?domain=`, GET y DELETE `/{id}`). No hay PUT:
 * cambiar = alta del nuevo + baja del viejo (si el alta falla, el viejo sigue). Los ids de registro son de
 * todo el servidor, así que antes de borrar se comprueba que el id está EN ESA ZONA.
 * Zona por defecto: CLI `dns --reset <zona> -ip <ip>` con la IP de la suscripción o del sitio.
 * Redirecciones web y de correo: Plesk no las tiene en su DNS (serían cambios de hosting o buzones),
 * así que este proveedor solo ofrece `records` y `reset`.
 */

export const PLESK_DNS_CAPABILITIES: readonly DnsCapability[] = ['records', 'reset'];

const recordRow = z.object({ id: z.coerce.number(), type: z.string(), host: z.string(), value: z.string(), opt: z.union([z.string(), z.number()]).nullable().optional(), ttl: z.union([z.string(), z.number()]).nullable().optional() }).passthrough();
const domainRow = z.object({ id: z.coerce.number(), name: z.string() }).passthrough();

const ZONE_TTL_MS = 10 * 60_000;
const ZONE_RE = /^(?=.{3,253}$)([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z0-9-]{2,63}$/;

/** `www.ejemplo.es.` en la zona `ejemplo.es` → `www`; el ápice → `@`. */
export function relativeHost(host: string, zone: string): string {
  return toRelativeHost(host, zone);
}

/**
 * Registro de Plesk → panel. Integración (2026-12-19): el formato es el del área de Dominios
 * (`dns/plesk-dns.ts`), que es quien pinta y edita la zona: SRV como «peso puerto destino» + prioridad.
 */
export function fromPleskRecord(r: z.infer<typeof recordRow>, zone: string): DnsRecord | null {
  return pleskToRecord({ ...r, id: String(r.id) }, zone);
}

/** Panel → cuerpo para `POST /dns/records` (nombres completos con punto final, SRV con «prioridad peso puerto» en `opt`). */
export function toPleskRecord(record: NewDnsRecord, zone: string): { type: string; host: string; value: string; opt: string; ttl: number } {
  return recordToPlesk(record, zone);
}

export class PleskDns implements DnsProvider {
  readonly kind = 'plesk' as const;
  readonly readOnly = false;
  readonly writeEnabled: boolean;
  readonly capabilities = PLESK_DNS_CAPABILITIES;
  private readonly servers: PleskServer[];
  private readonly transports: PleskTransport[];
  private readonly zones = new Map<string, { at: number; t: PleskTransport }>();
  private readonly now: () => number;

  constructor(options: { servers: PleskServer[]; writeEnabled: boolean; fetchImpl?: typeof fetch; logger?: PleskLogger; now?: () => number }) {
    this.servers = options.servers;
    this.writeEnabled = options.writeEnabled;
    this.now = options.now ?? Date.now;
    this.transports = options.servers.map(server => new PleskTransport({ server, fetchImpl: options.fetchImpl, logger: options.logger }));
  }

  /** Servidor que tiene la zona. */
  private async locate(zone: string, action: string): Promise<PleskTransport> {
    if (this.servers.length === 0) throw notConfigured('plesk', action, 'faltan PLESK_SERVERS');
    const name = zone.trim().toLowerCase().replace(/\.$/, '');
    // Una zona con caracteres raros no llega a Plesk.
    if (!ZONE_RE.test(name)) throw new ProviderError('zona no válida', { provider: 'plesk', action, kind: 'not_found' });
    const hit = this.zones.get(name);
    if (hit && this.now() - hit.at < ZONE_TTL_MS) return hit.t;
    for (const t of this.transports) {
      try {
        const rows = await t.rest('GET', '/domains', { action, schema: z.array(domainRow), query: { name } });
        if (rows.some(r => r.name.toLowerCase() === name)) {
          this.zones.set(name, { at: this.now(), t });
          return t;
        }
      } catch (error) {
        if (error instanceof ProviderError && error.kind === 'not_found') continue;
        // Un servidor caído no impide buscar en los demás.
      }
    }
    throw new ProviderError('zona no encontrada en ningún servidor Plesk', { provider: 'plesk', action, kind: 'not_found' });
  }

  private assertWrite(action: string): void {
    if (!this.writeEnabled) throw writesDisabled('plesk', action);
  }

  private async rows(zone: string, action: string): Promise<{ t: PleskTransport; rows: z.infer<typeof recordRow>[] }> {
    const t = await this.locate(zone, action);
    const rows = await t.rest('GET', '/dns/records', { action, schema: z.array(recordRow), query: { domain: zone.toLowerCase() } });
    return { t, rows };
  }

  async listRecords(zone: string): Promise<DnsRecord[]> {
    const { rows } = await this.rows(zone, 'listRecords');
    return rows.map(r => fromPleskRecord(r, zone)).filter((r): r is DnsRecord => r !== null);
  }

  async addRecord(zone: string, record: NewDnsRecord): Promise<{ id: string }> {
    this.assertWrite('addRecord');
    if (record.type === 'NS' && record.host === '@') throw new ProviderError('NS del ápice: solo lectura', { provider: 'plesk', action: 'addRecord', kind: 'unsupported' });
    const t = await this.locate(zone, 'addRecord');
    const r = await t.rest('POST', '/dns/records', { action: 'addRecord', schema: z.object({ id: z.coerce.number() }).passthrough(), query: { domain: zone.toLowerCase() }, body: toPleskRecord(record, zone.toLowerCase()) });
    return { id: String(r.id) };
  }

  /** El registro tiene que estar en ESTA zona y no ser de solo lectura. */
  private async ownedRecord(zone: string, id: string, action: string): Promise<{ t: PleskTransport; record: DnsRecord }> {
    const { t, rows } = await this.rows(zone, action);
    const row = rows.find(r => String(r.id) === id);
    const record = row ? fromPleskRecord(row, zone) : null;
    if (!record || record.readOnly) throw new ProviderError('registro no encontrado', { provider: 'plesk', action, kind: 'not_found' });
    return { t, record };
  }

  async updateRecord(zone: string, id: string, record: NewDnsRecord): Promise<void> {
    this.assertWrite('updateRecord');
    const { t } = await this.ownedRecord(zone, id, 'updateRecord');
    if (record.type === 'NS' && record.host === '@') throw new ProviderError('NS del ápice: solo lectura', { provider: 'plesk', action: 'updateRecord', kind: 'unsupported' });
    await t.rest('POST', '/dns/records', { action: 'updateRecord', schema: z.unknown(), query: { domain: zone.toLowerCase() }, body: toPleskRecord(record, zone.toLowerCase()) });
    await t.rest('DELETE', '/dns/records/:id', { action: 'updateRecord', schema: z.unknown(), params: { id } });
  }

  async deleteRecord(zone: string, id: string): Promise<void> {
    this.assertWrite('deleteRecord');
    const { t } = await this.ownedRecord(zone, id, 'deleteRecord');
    await t.rest('DELETE', '/dns/records/:id', { action: 'deleteRecord', schema: z.unknown(), params: { id } });
  }

  async resetZone(zone: string): Promise<void> {
    this.assertWrite('resetZone');
    const t = await this.locate(zone, 'resetZone');
    const name = zone.toLowerCase();
    let ip: string | null = null;
    for (const operator of ['webspace', 'site'] as const) {
      try {
        const root = await t.xml(packet(xml(operator, xml('get', xml('filter', xml('name', name)), xml('dataset', xml('gen_info'))))), { action: 'resetZone', operator: `${operator}.get` });
        ip = textAt(xmlOk(root, operator, 'get', 'resetZone')[0], 'data/gen_info/dns_ip_address');
        if (ip) break;
      } catch (error) {
        if (!(error instanceof ProviderError && error.kind === 'not_found')) throw error;
      }
    }
    if (!ip) throw unsupported('plesk', 'resetZone');
    await t.cli('dns', ['--reset', name, '-ip', ip], { action: 'resetZone' });
  }

  async listWebRedirects(): Promise<WebRedirect[]> {
    return [];
  }

  async addWebRedirect(): Promise<{ id: string }> {
    throw unsupported('plesk', 'addWebRedirect');
  }

  async deleteWebRedirect(): Promise<void> {
    throw unsupported('plesk', 'deleteWebRedirect');
  }

  async listMailForwards(): Promise<MailForward[]> {
    return [];
  }

  async addMailForward(): Promise<{ id: string }> {
    throw unsupported('plesk', 'addMailForward');
  }

  async deleteMailForward(): Promise<void> {
    throw unsupported('plesk', 'deleteMailForward');
  }
}
