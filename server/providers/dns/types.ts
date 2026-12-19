/**
 * DnsProvider: la zona DNS de un dominio y sus redirecciones.
 *
 * Quién la sirve se decide por los servidores DNS del dominio (`resolveDnsKind` en ./resolve.ts):
 *  - ns*.cloudinhosting.com → `plesk` (la zona está en el servidor Plesk del alojamiento del dominio);
 *  - servidores de DonDominio → `dondominio`; de dinahosting → `dinahosting`;
 *  - cualquier otro (Cloudflare, Google…) → `external`: solo lectura, se consulta por DNS público y se
 *    explica al cliente que la zona se gestiona fuera.
 *
 * El dominio llega de un `Domain` que el guarda de propiedad ya ha comprobado. Escrituras detrás de
 * PLESK_WRITE_ENABLED (zona en Plesk) o REGISTRAR_WRITE_ENABLED (zona en el registrador).
 */

export type DnsKind = 'plesk' | 'dondominio' | 'dinahosting' | 'external';

export const DNS_RECORD_TYPES = ['A', 'AAAA', 'CNAME', 'MX', 'TXT', 'SRV', 'CAA', 'NS'] as const;
export type DnsRecordType = (typeof DNS_RECORD_TYPES)[number];

export interface DnsRecord {
  /** Id del proveedor (opaco). Las altas no lo llevan. */
  id: string;
  type: DnsRecordType;
  /** Nombre relativo a la zona: `@`, `www`, `_dmarc`… */
  host: string;
  value: string;
  ttl: number;
  /** MX y SRV. */
  priority?: number | null;
  /** Registros que el cliente no puede tocar (p. ej. NS del apex). */
  readOnly?: boolean;
}

export type NewDnsRecord = Omit<DnsRecord, 'id' | 'readOnly'>;

export interface WebRedirect {
  id: string;
  source: string;
  target: string;
  type: 301 | 302 | 'frame';
}

export interface MailForward {
  id: string;
  from: string;
  to: string[];
}

export type DnsCapability = 'records' | 'reset' | 'web-redirects' | 'mail-forwards' | 'parking';

export interface DnsProvider {
  readonly kind: DnsKind;
  readonly readOnly: boolean;
  readonly writeEnabled: boolean;
  readonly capabilities: readonly DnsCapability[];

  listRecords(zone: string): Promise<DnsRecord[]>;
  addRecord(zone: string, record: NewDnsRecord): Promise<{ id: string }>;
  updateRecord(zone: string, id: string, record: NewDnsRecord): Promise<void>;
  deleteRecord(zone: string, id: string): Promise<void>;
  /** Vuelve a la zona por defecto (plantilla del servidor o del registrador). */
  resetZone(zone: string): Promise<void>;

  listWebRedirects(zone: string): Promise<WebRedirect[]>;
  addWebRedirect(zone: string, redirect: Omit<WebRedirect, 'id'>): Promise<{ id: string }>;
  deleteWebRedirect(zone: string, id: string): Promise<void>;
  listMailForwards(zone: string): Promise<MailForward[]>;
  addMailForward(zone: string, forward: Omit<MailForward, 'id'>): Promise<{ id: string }>;
  deleteMailForward(zone: string, id: string): Promise<void>;
}

// ─── Ampliaciones del área «dominios» (2026-12-19) ──────────────────────────

// Se añaden a `DnsProvider` por fusión de interfaces (solo se amplía, no se cambia lo de arriba).
export interface DnsProvider {
  /** Página de aparcamiento del registrador (DonDominio `service/parking*`, dinahosting `Domain_Parking_*`). */
  getParking?(zone: string): Promise<{ enabled: boolean }>;
  setParking?(zone: string, enabled: boolean): Promise<void>;
}
