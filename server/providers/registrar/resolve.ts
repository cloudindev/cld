import type { RegistrarName } from './types';

/**
 * De qué registrador es un dominio, según WHMCS. Regla (decisión 2026-12-19):
 *  - `dondominio` / `dinahosting` en WHMCS → ese proveedor.
 *  - Otro módulo de registrador en WHMCS → `whmcs-registrar` (acciones Domain* de WHMCS).
 *  - Sin registrador (la mayoría hoy) → null: el registro de proveedores intenta descubrirlo en las
 *    cuentas de DonDominio y dinahosting (`hasDomain`); si no aparece, el dominio queda en solo lectura
 *    con «Abrir ticket» (ver `UNKNOWN_REGISTRAR_MESSAGE`).
 */
export function registrarFromWhmcs(module: string | null | undefined): RegistrarName | null {
  const m = (module ?? '').trim().toLowerCase();
  if (m === '') return null;
  if (m === 'dondominio' || m === 'dondominiopremium') return 'dondominio';
  if (m === 'dinahosting') return 'dinahosting';
  return 'whmcs-registrar';
}

export const UNKNOWN_REGISTRAR_MESSAGE =
  'Este dominio está registrado con un proveedor que todavía no está conectado al panel. Puedes verlo, pero para cambiar sus servidores DNS, contactos, bloqueo o código de transferencia abre un ticket y lo hacemos por ti.';

export type RegistrarResolution =
  | { kind: 'provider'; name: RegistrarName; source: 'whmcs' | 'discovered' }
  | { kind: 'unknown'; message: string };
