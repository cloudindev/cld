import { z } from 'zod';
import { parsePriority, parseTtl, toFqdn, toRelativeHost } from './names';
import type { DnsCapability, DnsRecord, DnsRecordType, NewDnsRecord } from './types';
import { DNS_RECORD_TYPES } from './types';

/**
 * Formato de los registros de la zona DNS en Plesk (dominios con ns*.cloudinhosting.com).
 * Integración (2026-12-19): el cliente es UNO, el de Web Cloud (`hosting/plesk-dns.ts`, con el transporte
 * común de Plesk y la lista blanca de la CLI); aquí quedan la conversión y las capacidades que usa.
 * API REST v2 de Plesk:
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

/** Forma de un registro de `GET /api/v2/dns/records` (el cliente la valida con zod). */
export const pleskRecordSchema = z.object({
  id: z.union([z.number(), z.string()]).transform(v => String(v)),
  type: z.string(),
  host: z.string(),
  value: z.string(),
  opt: z.union([z.string(), z.number()]).optional().nullable(),
  ttl: z.union([z.string(), z.number()]).optional().nullable(),
});

function isRecordType(t: string): t is DnsRecordType {
  return (DNS_RECORD_TYPES as readonly string[]).includes(t);
}

/** Registro de Plesk → panel. SRV en Plesk: host `_svc._proto`, valor el destino y `opt` "prioridad peso puerto". */
export function pleskToRecord(r: z.infer<typeof pleskRecordSchema>, zone: string): DnsRecord | null {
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
