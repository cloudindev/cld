/**
 * Límites del área «soporte» que también usa el navegador (formularios). Sin dependencias: los
 * componentes de cliente importan de aquí y no de rules.ts (que arrastra zod).
 */

export const SUBJECT_MAX = 150;
export const MESSAGE_MIN = 10;
export const MESSAGE_MAX = 20_000;

/**
 * Límites de los adjuntos. Salen de tres topes:
 *  - Vercel admite cuerpos de hasta 4,5 MB por petición;
 *  - WHMCS recibe el fichero en base64 dentro de un JSON en base64 (×1,8 aprox.): con 3 MB el cuerpo
 *    hacia WHMCS se queda por debajo de los 8 MB de `post_max_size` habituales;
 *  - los tipos deben estar también en «Allowed File Attachment Types» de WHMCS.
 */
export const ATTACHMENT_LIMITS = {
  maxFiles: 3,
  maxFileBytes: 2 * 1024 * 1024,
  maxTotalBytes: 3 * 1024 * 1024,
  extensions: ['jpg', 'jpeg', 'png', 'gif', 'pdf', 'txt', 'log', 'zip'] as const,
};

export type AttachmentExtension = (typeof ATTACHMENT_LIMITS.extensions)[number];

/** Texto para la ayuda del formulario. */
export const ATTACHMENT_HELP = `Hasta ${ATTACHMENT_LIMITS.maxFiles} archivos (JPG, PNG, GIF, PDF, TXT, LOG o ZIP), de 2 MB como máximo cada uno y 3 MB en total.`;

/** Atributo `accept` del campo de fichero. */
export const ATTACHMENT_ACCEPT = ATTACHMENT_LIMITS.extensions.map(e => `.${e}`).join(',');

export function extensionOf(filename: string): string {
  const m = /\.([a-z0-9]{1,8})$/i.exec(filename.trim());
  return m ? m[1]!.toLowerCase() : '';
}

