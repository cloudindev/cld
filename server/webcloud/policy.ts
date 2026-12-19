/**
 * Reglas puras de Web Cloud (sin E/S; probadas en policy.test.ts).
 */
import type { Service } from '../providers/billing/types';
import type { Classification } from '../panel/classify';

export type WebCloudSection = 'hosting' | 'email';

export function sectionHref(section: WebCloudSection): string {
  return section === 'email' ? '/panel/web-cloud/correo/' : '/panel/web-cloud/alojamientos/';
}

/**
 * ¿Se puede gestionar con Plesk? Mismo criterio que `requireOwnedSubscription` (servicio de Web Cloud,
 * módulo Plesk, con servidor y dominio, activo o suspendido). Se comprueba ANTES de llamar al guarda para
 * no auditar como «acceso denegado» la ficha de un alojamiento propio que simplemente está cancelado.
 */
export function isManageable(s: Pick<Service, 'status' | 'serverId' | 'domain'> & { username?: string | null; classification: Classification }): boolean {
  const c = s.classification;
  // Sin usuario del sistema no se puede casar con su suscripción de Plesk (ver requireOwnedSubscription).
  return c.universe === 'web-cloud' && c.managedBy === 'plesk' && s.serverId !== null && !!s.domain && !!s.username?.trim() && ['Active', 'Suspended'].includes(s.status);
}

/** Solo un alojamiento activo admite cambios. Suspendido = solo lectura (se explica en la ficha). */
export function isWritable(s: Pick<Service, 'status'>): boolean {
  return s.status === 'Active';
}

/**
 * Acciones sensibles (docs/panel-cliente.md §3.3): piden confirmar la identidad (contraseña o 2FA en los
 * últimos 10 minutos), cuentan en el límite `sensitive` y quedan en la auditoría. Son las que borran
 * datos o dan acceso completo al alojamiento.
 */
export const SENSITIVE_ACTIONS = new Set([
  // Revisión de seguridad 2026-12-19: también las que DAN acceso (leer el correo de un buzón, desviarlo
  // entero a otra dirección, o entrar por FTP o a una base de datos), no solo las que borran.
  'webcloud.buzon.contrasena',
  'webcloud.buzon.reenvio',
  'webcloud.ftp.crear',
  'webcloud.ftp.contrasena',
  'webcloud.bd_usuario.crear',
  'webcloud.bd_usuario.contrasena',
  'webcloud.buzon.borrar',
  'webcloud.ftp.borrar',
  'webcloud.bd.borrar',
  'webcloud.bd_usuario.borrar',
  'webcloud.subdominio.borrar',
  'webcloud.alojamiento.contrasena',
]);

export function isSensitive(action: string): boolean {
  return SENSITIVE_ACTIONS.has(action);
}

/** Pestañas de la ficha de un alojamiento (docs/panel-cliente.md §4, Web Cloud). */
export function hostingTabs(base: string): { href: string; label: string; exact?: boolean }[] {
  return [
    { href: base, label: 'Resumen', exact: true },
    { href: `${base}correo/`, label: 'Correo' },
    { href: `${base}ftp/`, label: 'FTP' },
    { href: `${base}bases-de-datos/`, label: 'Bases de datos' },
    { href: `${base}dominios/`, label: 'Dominios' },
    { href: `${base}apps/`, label: 'Apps' },
    { href: `${base}copias/`, label: 'Copias' },
    { href: `${base}servidor/`, label: 'Servidor' },
    { href: `${base}seguridad/`, label: 'Seguridad' },
    { href: `${base}consumo/`, label: 'Consumo' },
  ];
}

/** Porcentaje de uso (0–100) o null si no hay límite. */
export function usagePercent(used: number | null, limit: number | null): number | null {
  if (used === null || limit === null || limit <= 0) return null;
  return Math.min(100, Math.max(0, Math.round((used / limit) * 100)));
}

/** «1,8 GB», «812 MB». */
export function formatMb(mb: number | null | undefined): string {
  if (mb === null || mb === undefined) return '—';
  if (mb >= 1024) return `${(mb / 1024).toLocaleString('es-ES', { maximumFractionDigits: 1 })} GB`;
  return `${Math.round(mb).toLocaleString('es-ES')} MB`;
}

/** Buzón de la consulta (`?direccion=info%40ejemplo.es`) → dirección en minúsculas, o null si no lo parece. */
export function mailboxFromParam(raw: string): string | null {
  let v: string;
  try {
    v = decodeURIComponent(raw).trim().toLowerCase();
  } catch {
    return null;
  }
  return /^[a-z0-9._-]{1,64}@[a-z0-9.-]{3,253}$/.test(v) ? v : null;
}
