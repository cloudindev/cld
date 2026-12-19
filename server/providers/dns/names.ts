/**
 * Nombres de registros DNS: los proveedores usan nombres completos (`www.ejemplo.es.`) y el panel usa
 * nombres relativos a la zona (`www`, `@`). Funciones puras, con pruebas en dns-providers.test.ts.
 */

/** `www.ejemplo.es.` + `ejemplo.es` → `www`; el propio apex → `@`. Si no es de la zona, se deja tal cual. */
export function toRelativeHost(name: string, zone: string): string {
  const n = name.trim().toLowerCase().replace(/\.$/, '');
  const z = zone.trim().toLowerCase().replace(/\.$/, '');
  if (n === '' || n === '@' || n === z) return '@';
  if (n.endsWith(`.${z}`)) return n.slice(0, -(z.length + 1));
  return n;
}

/** `www` + `ejemplo.es` → `www.ejemplo.es`; `@` → `ejemplo.es`. Sin punto final. */
export function toFqdn(host: string, zone: string): string {
  const h = host.trim().toLowerCase().replace(/\.$/, '');
  const z = zone.trim().toLowerCase().replace(/\.$/, '');
  if (h === '' || h === '@' || h === z) return z;
  if (h.endsWith(`.${z}`)) return h;
  return `${h}.${z}`;
}

/** TTL de un proveedor (`"-"`, `""`, número o texto) → segundos (3600 por defecto). */
export function parseTtl(value: unknown, fallback = 3600): number {
  const n = typeof value === 'number' ? value : typeof value === 'string' ? Number(value) : Number.NaN;
  return Number.isFinite(n) && n > 0 ? Math.trunc(n) : fallback;
}

/** Prioridad (`"-"` = sin prioridad). */
export function parsePriority(value: unknown): number | null {
  const n = typeof value === 'number' ? value : typeof value === 'string' && value.trim() !== '' && value !== '-' ? Number(value) : Number.NaN;
  return Number.isFinite(n) ? Math.trunc(n) : null;
}

/** Id opaco y reversible para proveedores sin id de registro (dinahosting): base64url de JSON. */
export function encodeRecordKey(parts: Record<string, string | number | null>): string {
  return Buffer.from(JSON.stringify(parts), 'utf8').toString('base64url');
}

export function decodeRecordKey(id: string): Record<string, string | number | null> | null {
  try {
    const parsed: unknown = JSON.parse(Buffer.from(id, 'base64url').toString('utf8'));
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
    const out: Record<string, string | number | null> = {};
    for (const [k, v] of Object.entries(parsed as Record<string, unknown>)) {
      if (typeof v === 'string' || typeof v === 'number' || v === null) out[k] = v;
    }
    return out;
  } catch {
    return null;
  }
}
