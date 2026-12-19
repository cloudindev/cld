import { daysUntil } from '../../lib/panel/format';
import type { Domain } from '../providers/billing/types';
import type { DnsKind } from '../providers/dns/types';
import type { RegistrarName } from '../providers/registrar/types';
import type { Tone } from '../../lib/panel/status';

/** Reglas de presentación del área «dominios» (puras, con pruebas en view.test.ts). */

export const REGISTRAR_LABEL: Record<RegistrarName, string> = {
  dondominio: 'DonDominio',
  dinahosting: 'dinahosting',
  'whmcs-registrar': 'Registrador de WHMCS',
};

export const DNS_KIND_LABEL: Record<DnsKind, string> = {
  plesk: 'Servidores de Cloudin',
  dondominio: 'DNS de DonDominio',
  dinahosting: 'DNS de dinahosting',
  external: 'DNS externo',
};

/** Tipos de registro que se pueden crear según dónde está la zona. */
export function recordTypesFor(kind: DnsKind): readonly string[] {
  if (kind === 'external') return [];
  if (kind === 'dinahosting') return ['A', 'AAAA', 'CNAME', 'MX', 'TXT', 'SRV'];
  return ['A', 'AAAA', 'CNAME', 'MX', 'TXT', 'SRV', 'CAA'];
}

export interface ExpiryInfo {
  days: number | null;
  tone: Tone;
  label: string;
}

/** Vencimiento: rojo si ya pasó, ámbar en los 30 días anteriores. */
export function expiryInfo(expiryDate: string | null, now: Date = new Date()): ExpiryInfo {
  const days = daysUntil(expiryDate, now);
  if (days === null) return { days, tone: 'neutral', label: 'Sin fecha' };
  if (days < 0) return { days, tone: 'danger', label: `Caducó hace ${-days} ${-days === 1 ? 'día' : 'días'}` };
  if (days === 0) return { days, tone: 'danger', label: 'Caduca hoy' };
  if (days <= 30) return { days, tone: 'warning', label: `Quedan ${days} ${days === 1 ? 'día' : 'días'}` };
  return { days, tone: 'success', label: `Quedan ${days} días` };
}

const NOT_RENEWABLE = ['cancelled', 'transferred away', 'fraud', 'pending', 'pending transfer', 'pending registration'];

/** ¿Se puede pedir la renovación desde el panel? (genera factura en WHMCS). */
export function canRequestRenewal(domain: Pick<Domain, 'status'>): boolean {
  return !NOT_RENEWABLE.includes(domain.status.trim().toLowerCase());
}

/** Pestañas de la ficha de un dominio. */
export function domainTabs(name: string): { href: string; label: string; exact?: boolean }[] {
  const base = `/panel/dominios/${encodeURIComponent(name)}/`;
  return [
    { href: base, label: 'Resumen', exact: true },
    { href: `${base}dns/`, label: 'Servidores DNS' },
    { href: `${base}zona/`, label: 'Zona DNS' },
    { href: `${base}dnssec/`, label: 'DNSSEC' },
    { href: `${base}redirecciones/`, label: 'Redirecciones' },
    { href: `${base}contactos/`, label: 'Contactos' },
    { href: `${base}seguridad/`, label: 'Seguridad' },
  ];
}

export const CONTACT_ROLE_LABEL = { owner: 'Titular', admin: 'Administrativo', tech: 'Técnico', billing: 'Facturación' } as const;

/** Estado normalizado de un registrador (`active`, `pending-transfer`…) → etiqueta de WHMCS para el badge. */
export function registrarStatusForBadge(status: string): string {
  const map: Record<string, string> = { active: 'Active', expired: 'Expired', redemption: 'Redemption', pending: 'Pending Registration', 'pending-transfer': 'Pending Transfer', cancelled: 'Cancelled' };
  return map[status] ?? status;
}
