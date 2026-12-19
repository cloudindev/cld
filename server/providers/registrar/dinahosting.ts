import { notConfiguredProvider } from '../stub';
import type { RegistrarCapability, RegistrarProvider } from './types';

/**
 * Cliente real de dinahosting. ESTADO: esqueleto.
 *
 * Notas (API de revendedor de dinahosting, https://dinahosting.com/api): endpoint
 * `https://dinahosting.com/special/api.php` (DINAHOSTING_API_URL), autenticación HTTP básica con
 * DINAHOSTING_USER / DINAHOSTING_PASSWORD, parámetro `command` (`Domain_GetInfo`, `Domain_Check`,
 * `Domain_Nameservers_Set`, `Domain_Lock`/`Domain_Unlock`, `Domain_GetAuthCode`, `Domain_Contact_*`,
 * `Domain_Whois_Privacy_*`, `Domain_Dnssec_*`, zona `Domain_Zone_*`, `Domain_Forward_*`). Respuesta
 * JSON con `responseCode` (1000 = correcto). La cuenta tiene restricción de IP: hay que dar de alta la
 * IP del reenviador. Las credenciales existen en .env.local pero NO se han probado: lectura primero.
 */
export const DINAHOSTING_CAPABILITIES: readonly RegistrarCapability[] = [
  'info', 'availability', 'renew', 'nameservers', 'lock', 'authcode', 'contacts', 'privacy', 'dnssec',
];

export function createDinahostingRegistrar(options: { configured: boolean; writeEnabled: boolean }): RegistrarProvider {
  return notConfiguredProvider<RegistrarProvider>(
    'dinahosting',
    { name: 'dinahosting', writeEnabled: options.writeEnabled, capabilities: DINAHOSTING_CAPABILITIES },
    options.configured ? 'cliente HTTP de dinahosting pendiente de implementar' : 'faltan DINAHOSTING_USER / DINAHOSTING_PASSWORD',
  );
}
