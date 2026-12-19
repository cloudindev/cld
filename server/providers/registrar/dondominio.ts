import { notConfiguredProvider } from '../stub';
import type { RegistrarCapability, RegistrarProvider } from './types';

/**
 * Cliente real de DonDominio. ESTADO: esqueleto (no hay credenciales de Cloudin todavía).
 *
 * Notas para implementarlo (documentación oficial https://dondominio.dev/es/api/docs/api/):
 *  - Endpoint `https://simple-api.dondominio.net` (DONDOMINIO_API_URL). POST con `apiuser` y
 *    `apipasswd` (DONDOMINIO_API_USER / DONDOMINIO_API_PASSWORD) y la IP de salida en su lista blanca:
 *    desde Vercel hará falta el reenviador de IP fija, igual que con WHMCS.
 *  - Acciones: `domain/check`, `domain/create`, `domain/transfer`, `domain/renew`, `domain/getinfo`
 *    (`infoType`: status, contact, nameservers, authcode, dnssec, gluerecords), `domain/update`
 *    (`updateType`: contact, nameservers, transferBlock, block, whoisPrivacy, renewalMode),
 *    `domain/dnssecadd`, `domain/dnssecdelete`, `domain/glueRecordCreate…`, `domain/list`,
 *    y la zona: `domain/dnsgetinfo`, `domain/dnscreate`, `domain/dnsupdate`, `domain/dnsdelete`.
 *  - Respuesta `{ success, errorCode, errorCodeMsg, responseData }`: validar con zod.
 *  - Escrituras detrás de REGISTRAR_WRITE_ENABLED; el authcode nunca en logs.
 */
export const DONDOMINIO_CAPABILITIES: readonly RegistrarCapability[] = [
  'info', 'availability', 'register', 'transfer', 'renew', 'nameservers', 'lock', 'authcode', 'contacts', 'privacy', 'dnssec', 'glue',
];

export function createDonDominioRegistrar(options: { configured: boolean; writeEnabled: boolean }): RegistrarProvider {
  return notConfiguredProvider<RegistrarProvider>(
    'dondominio',
    { name: 'dondominio', writeEnabled: options.writeEnabled, capabilities: DONDOMINIO_CAPABILITIES },
    options.configured ? 'cliente HTTP de DonDominio pendiente de implementar' : 'faltan DONDOMINIO_API_USER / DONDOMINIO_API_PASSWORD',
  );
}
