import type { DnsKind } from './types';

/**
 * Proveedor de la zona DNS según los servidores DNS del dominio (decisión 2026-12-19).
 * Todos los NS tienen que ser del mismo proveedor; si se mezclan, la zona se trata como externa.
 */

const PATTERNS: readonly { kind: Exclude<DnsKind, 'external'>; re: RegExp }[] = [
  { kind: 'plesk', re: /(^|\.)cloudinhosting\.com\.?$/i },
  { kind: 'dondominio', re: /(^|\.)(dondominio\.(com|net|es)|dondns\.net)\.?$/i },
  { kind: 'dinahosting', re: /(^|\.)dinahosting\.com\.?$/i },
];

export interface DnsResolution {
  kind: DnsKind;
  /** Por qué es externa (para explicarlo en la ficha). */
  /** `inactive`: el dominio no está activo en WHMCS y la zona no se consulta (ver `isManageableDomainStatus`). */
  reason: 'match' | 'no-nameservers' | 'mixed' | 'third-party' | 'inactive';
}

export function resolveDnsKind(nameservers: readonly string[]): DnsResolution {
  const ns = nameservers.map(n => n.trim().toLowerCase()).filter(Boolean);
  if (ns.length === 0) return { kind: 'external', reason: 'no-nameservers' };
  const kinds = new Set(ns.map(n => PATTERNS.find(p => p.re.test(n))?.kind ?? 'external'));
  if (kinds.size > 1) return { kind: 'external', reason: 'mixed' };
  const [kind] = [...kinds] as [DnsKind];
  return { kind, reason: kind === 'external' ? 'third-party' : 'match' };
}

export const EXTERNAL_DNS_MESSAGE: Record<DnsResolution['reason'], string> = {
  match: '',
  'no-nameservers': 'No hemos podido leer los servidores DNS de este dominio. Si quieres que gestionemos su zona, abre un ticket.',
  mixed: 'Este dominio usa servidores DNS de varios proveedores a la vez. Te mostramos la zona en solo lectura; para cambiarla, abre un ticket.',
  inactive: 'Este dominio no está activo en tu cuenta (pendiente, caducado, cancelado o transferido): su zona DNS no se puede ver ni cambiar desde el panel. Si necesitas algo, abre un ticket.',
  'third-party': 'La zona DNS de este dominio se gestiona fuera de Cloudin (en el proveedor de sus servidores DNS). Te la mostramos en solo lectura; los cambios se hacen allí o abriendo un ticket.',
};
