/** Nombres y opciones de las cookies del acceso. Ninguna es legible por JavaScript salvo `cld_hint`. */
export const SESSION_COOKIE = 'cld_session';
/** Login con contraseña correcta que aún debe el código TOTP (firmada, 10 minutos). */
export const PENDING_MFA_COOKIE = 'cld_pending_mfa';
/** Alta de TOTP en curso (secreto firmado, 10 minutos). */
export const TOTP_SETUP_COOKIE = 'cld_totp_setup';
/**
 * Pista NO sensible («hay sesión») que lee la cabecera de las páginas estáticas para decidir si pide
 * `/api/sesion/`. No da acceso a nada: la sesión real es `cld_session` (httpOnly).
 */
export const HINT_COOKIE = 'cld_hint';

export function cookieBase(production: boolean) {
  return { httpOnly: true, secure: production, sameSite: 'lax' as const, path: '/' };
}
