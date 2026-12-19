import { z } from 'zod';
import { ProviderError, unsupported, writesDisabled } from '../errors';
import type { PleskServer } from '../hosting/plesk';
import { parsePriority, parseTtl, toFqdn, toRelativeHost } from './names';
import type { DnsCapability, DnsProvider, DnsRecord, DnsRecordType, MailForward, NewDnsRecord, WebRedirect } from './types';
import { DNS_RECORD_TYPES } from './types';

/**
 * Zona DNS en Plesk (dominios con ns*.cloudinhosting.com). API REST v2 de Plesk:
 *  - `GET  /api/v2/domains?name=<zona>`: en qué servidor está la zona (se recorre PLESK_SERVERS; se cachea);
 *  - `GET  /api/v2/dns/records?domain=<zona>` · `POST /api/v2/dns/records?domain=<zona>`;
 *  - `PUT  /api/v2/dns/records/<id>` · `DELETE /api/v2/dns/records/<id>`;
 *  - restaurar: CLI `dns --reset <zona>` por `POST /api/v2/cli/dns/call` (única llamada CLI de esta
 *    área; zona validada, parámetros en array y nada más que `--reset`).
 * La clave es de administrador: por eso se comprueba SIEMPRE que el id del registro está en la zona del
 * dominio (ya comprobado por el guarda) antes de cambiarlo o borrarlo.
 * Las redirecciones web y de correo de un dominio alojado se hacen en el alojamiento (área Web Cloud):
 * aquí no se ofrecen.
 */
export const PLESK_DNS_CAPABILITIES: readonly DnsCapability[] = ['records', 'reset'];

const recordSchema = z.object({
  id: z.union([z.number(), z.string()]).transform(v => String(v)),
  type: z.string(),
  host: z.string(),
  value: z.string(),
  opt: z.union([z.string(), z.number()]).optional().nullable(),
  ttl: z.union([z.string(), z.number()]).optional().nullable(),
});
const recordsSchema = z.array(recordSchema);
const domainsSchema = z.array(z.object({ id: z.union([z.number(), z.string()]), name: z.string() }).passthrough());

const ZONE_RE = /^(?=.{3,253}$)([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z0-9-]{2,63}$/;

function isRecordType(t: string): t is DnsRecordType {
  return (DNS_RECORD_TYPES as readonly string[]).includes(t);
}

/** Registro de Plesk → panel. SRV en Plesk: host `_svc._proto`, valor el destino y `opt` "prioridad peso puerto". */
export function pleskToRecord(r: z.infer<typeof recordSchema>, zone: string): DnsRecord | null {
  const type = r.type.toUpperCase();
  if (!isRecordType(type)) return null;
  const host = toRelativeHost(r.host, zone);
  const value = r.value.replace(/\.$/, '');
  const ttl = parseTtl(r.ttl);
  if (type === 'MX') return { id: r.id, type, host, value, ttl, priority: parsePriority(r.opt) ?? 10 };
  if (type === 'SRV') {
    const [priority, weight, port] = String(r.opt ?? '').trim().split(/\s+/);
    return { id: r.id, type, host, value: `${weight ?? 0} ${port ?? 0} ${value}`, ttl, priority: parsePriority(priority) ?? 0 };
  }
  return { id: r.id, type, host, value, ttl, priority: null, readOnly: type === 'NS' && host === '@' };
}

/** Panel → cuerpo para Plesk. */
export function recordToPlesk(record: NewDnsRecord, zone: string): { type: string; host: string; value: string; opt: string; ttl: number } {
  const host = `${toFqdn(record.host, zone)}.`;
  if (record.type === 'MX') return { type: 'MX', host, value: `${record.value.replace(/\.$/, '')}.`, opt: String(record.priority ?? 10), ttl: record.ttl };
  if (record.type === 'SRV') {
    const [weight, port, target] = record.value.trim().split(/\s+/);
    return { type: 'SRV', host, value: `${(target ?? '').replace(/\.$/, '')}.`, opt: `${record.priority ?? 0} ${weight ?? 0} ${port ?? 0}`, ttl: record.ttl };
  }
  const needsDot = record.type === 'CNAME' || record.type === 'NS';
  return { type: record.type, host, value: needsDot ? `${record.value.replace(/\.$/, '')}.` : record.value, opt: '', ttl: record.ttl };
}

export interface PleskDnsOptions {
  servers: PleskServer[];
  writeEnabled: boolean;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
}

export class PleskDns implements DnsProvider {
  readonly kind = 'plesk' as const;
  readonly readOnly = false;
  readonly capabilities = PLESK_DNS_CAPABILITIES;
  readonly writeEnabled: boolean;
  private readonly zoneServer = new Map<string, { serverId: number; at: number }>();

  constructor(private readonly o: PleskDnsOptions) {
    this.writeEnabled = o.writeEnabled;
  }

  async listRecords(zone: string): Promise<DnsRecord[]> {
    const zn = this.zoneName(zone, 'listRecords');
    const server = await this.serverFor(zn, 'listRecords');
    const rows = await this.request(server, 'GET', `/api/v2/dns/records?domain=${encodeURIComponent(zn)}`, undefined, recordsSchema, 'listRecords');
    return rows.map(r => pleskToRecord(r, zn)).filter((r): r is DnsRecord => r !== null);
  }

  async addRecord(zone: string, record: NewDnsRecord): Promise<{ id: string }> {
    this.assertWrite('addRecord');
    const zn = this.zoneName(zone, 'addRecord');
    const server = await this.serverFor(zn, 'addRecord');
    const r = await this.request(server, 'POST', `/api/v2/dns/records?domain=${encodeURIComponent(zn)}`, recordToPlesk(record, zn), z.object({ id: z.union([z.number(), z.string()]) }), 'addRecord');
    return { id: String(r.id) };
  }

  async updateRecord(zone: string, id: string, record: NewDnsRecord): Promise<void> {
    this.assertWrite('updateRecord');
    const zn = this.zoneName(zone, 'updateRecord');
    const server = await this.ownedRecord(zn, id, 'updateRecord');
    await this.request(server, 'PUT', `/api/v2/dns/records/${encodeURIComponent(id)}`, recordToPlesk(record, zn), z.unknown(), 'updateRecord');
  }

  async deleteRecord(zone: string, id: string): Promise<void> {
    this.assertWrite('deleteRecord');
    const zn = this.zoneName(zone, 'deleteRecord');
    const server = await this.ownedRecord(zn, id, 'deleteRecord');
    await this.request(server, 'DELETE', `/api/v2/dns/records/${encodeURIComponent(id)}`, undefined, z.unknown(), 'deleteRecord');
  }

  async resetZone(zone: string): Promise<void> {
    this.assertWrite('resetZone');
    const zn = this.zoneName(zone, 'resetZone');
    const server = await this.serverFor(zn, 'resetZone');
    const r = await this.request(server, 'POST', '/api/v2/cli/dns/call', { params: ['--reset', zn] }, z.object({ code: z.number().optional() }).passthrough(), 'resetZone');
    if (typeof r.code === 'number' && r.code !== 0) throw new ProviderError(`dns --reset code=${r.code}`, { provider: 'plesk', action: 'resetZone', kind: 'api_error' });
  }

  async listWebRedirects(): Promise<WebRedirect[]> {
    throw unsupported('plesk', 'listWebRedirects');
  }

  async addWebRedirect(): Promise<{ id: string }> {
    throw unsupported('plesk', 'addWebRedirect');
  }

  async deleteWebRedirect(): Promise<void> {
    throw unsupported('plesk', 'deleteWebRedirect');
  }

  async listMailForwards(): Promise<MailForward[]> {
    throw unsupported('plesk', 'listMailForwards');
  }

  async addMailForward(): Promise<{ id: string }> {
    throw unsupported('plesk', 'addMailForward');
  }

  async deleteMailForward(): Promise<void> {
    throw unsupported('plesk', 'deleteMailForward');
  }

  // ─── internos ──────────────────────────────────────────────────────────────

  private zoneName(zone: string, action: string): string {
    const zn = zone.trim().toLowerCase().replace(/\.$/, '');
    if (!ZONE_RE.test(zn)) throw new ProviderError('zona no válida', { provider: 'plesk', action, kind: 'not_found' });
    return zn;
  }

  /** El id tiene que estar entre los registros de ESTA zona (la clave de Plesk es de administrador). */
  private async ownedRecord(zone: string, id: string, action: string): Promise<PleskServer> {
    const server = await this.serverFor(zone, action);
    const rows = await this.request(server, 'GET', `/api/v2/dns/records?domain=${encodeURIComponent(zone)}`, undefined, recordsSchema, action);
    const found = rows.map(r => pleskToRecord(r, zone)).find(r => r?.id === id);
    if (!found || found.readOnly) throw new ProviderError('registro no encontrado en la zona', { provider: 'plesk', action, kind: 'not_found' });
    return server;
  }

  private async serverFor(zone: string, action: string): Promise<PleskServer> {
    if (this.o.servers.length === 0) throw new ProviderError('sin servidores Plesk', { provider: 'plesk', action, kind: 'not_configured' });
    const cached = this.zoneServer.get(zone);
    if (cached && Date.now() - cached.at < 10 * 60_000) {
      const s = this.o.servers.find(x => x.id === cached.serverId);
      if (s) return s;
    }
    for (const server of this.o.servers) {
      try {
        const list = await this.request(server, 'GET', `/api/v2/domains?name=${encodeURIComponent(zone)}`, undefined, domainsSchema, action);
        if (list.some(d => d.name.toLowerCase() === zone)) {
          this.zoneServer.set(zone, { serverId: server.id, at: Date.now() });
          return server;
        }
      } catch {
        // Un servidor caído no impide buscar en los demás.
      }
    }
    throw new ProviderError('zona no encontrada en ningún servidor Plesk', { provider: 'plesk', action, kind: 'not_found' });
  }

  private async request<T extends z.ZodTypeAny>(server: PleskServer, method: string, path: string, body: unknown, schema: T, action: string): Promise<z.output<T>> {
    const controller = new AbortController();
    const timeoutMs = this.o.timeoutMs ?? 15_000;
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    let response: Response;
    try {
      response = await (this.o.fetchImpl ?? fetch)(`https://${server.host}:${server.port}${path}`, {
        method,
        headers: { 'x-api-key': server.apiKey, accept: 'application/json', ...(body === undefined ? {} : { 'content-type': 'application/json' }) },
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: controller.signal,
        cache: 'no-store',
      });
    } catch (error) {
      const aborted = controller.signal.aborted;
      throw new ProviderError(aborted ? `sin respuesta en ${timeoutMs} ms` : 'error de red', { provider: 'plesk', action, kind: aborted ? 'timeout' : 'network', cause: error });
    } finally {
      clearTimeout(timer);
    }
    const httpStatus = response.status;
    const raw = await response.text().catch(() => '');
    if (httpStatus === 404) throw new ProviderError('no encontrado', { provider: 'plesk', action, kind: 'not_found', httpStatus });
    if (httpStatus >= 500) throw new ProviderError(`HTTP ${httpStatus}`, { provider: 'plesk', action, kind: 'server_error', httpStatus });
    if (httpStatus >= 400) throw new ProviderError(`HTTP ${httpStatus}`, { provider: 'plesk', action, kind: httpStatus === 401 || httpStatus === 403 ? 'client_error' : 'api_error', httpStatus });
    let parsed: unknown = null;
    if (raw.trim() !== '') {
      try {
        parsed = JSON.parse(raw);
      } catch (error) {
        throw new ProviderError('la respuesta no es JSON', { provider: 'plesk', action, kind: 'invalid_response', httpStatus, cause: error });
      }
    }
    const r = schema.safeParse(parsed);
    if (!r.success) throw new ProviderError('forma inesperada', { provider: 'plesk', action, kind: 'invalid_response', httpStatus });
    return r.data as z.output<T>;
  }

  private assertWrite(action: string): void {
    if (!this.writeEnabled) throw writesDisabled('plesk', action);
  }
}
