import { z } from 'zod';

/**
 * Validación (zod) de todo lo que llega de los formularios de Web Cloud. Sin E/S; probado en
 * schemas.test.ts. Los mensajes van en español. Los nombres siguen las reglas de Plesk (docs Obsidian:
 * buzones, usuarios FTP y de bases de datos, subdominios) y cierran la puerta a rutas con `..`, saltos
 * de línea o valores que empiecen por «-» (en la CLI serían opciones).
 */

const trimmed = (max: number) => z.string().trim().max(max, `Máximo ${max} caracteres.`);

/** Contraseña de buzón, FTP, base de datos, WordPress, directorio protegido o alojamiento. */
export const passwordSchema = z
  .string()
  .min(10, 'La contraseña necesita al menos 10 caracteres.')
  .max(64, 'La contraseña no puede pasar de 64 caracteres.')
  .regex(/^[\x21-\x7e]+$/, 'Usa letras, números y símbolos, sin espacios ni acentos.')
  .regex(/^[^"'`\\]+$/, 'Sin comillas ni barras invertidas.')
  .refine(v => !v.startsWith('-'), 'La contraseña no puede empezar por un guion.')
  .refine(v => /[a-z]/.test(v) && /[A-Z]/.test(v) && /\d/.test(v), 'Combina mayúsculas, minúsculas y números.');

/** La contraseña no puede contener el usuario (Plesk la rechaza con su política de seguridad). */
export function passwordFor(login: string) {
  return passwordSchema.refine(p => login.length < 3 || !p.toLowerCase().includes(login.toLowerCase()), 'La contraseña no puede contener el nombre de usuario.');
}

export const localPartSchema = z
  .string()
  .trim()
  .toLowerCase()
  .regex(/^[a-z0-9](?:[a-z0-9._-]{0,62}[a-z0-9])?$/, 'Solo letras, números, puntos, guiones y guiones bajos (sin empezar ni acabar con ellos).')
  .refine(v => !v.includes('..'), 'Sin dos puntos seguidos.');

export const emailSchema = z.string().trim().toLowerCase().max(254).email('Escribe un correo válido.');

/** `info@dominio` del propio alojamiento (se comprueba después que es de la suscripción). */
export const mailboxAddressSchema = z
  .string()
  .trim()
  .toLowerCase()
  .max(254)
  .regex(/^[a-z0-9._-]{1,64}@[a-z0-9.-]{3,253}$/, 'Buzón no válido.');

/** '' o número de MB (valores del selector). '' = el máximo del plan. */
export const quotaSchema = z
  .union([z.literal(''), z.coerce.number().int().min(100, 'Mínimo 100 MB.').max(102_400, 'Máximo 100 GB.')])
  .transform(v => (v === '' ? null : v));

function list(raw: string): string[] {
  return raw
    .split(/[\s,;]+/)
    .map(x => x.trim().toLowerCase())
    .filter(Boolean);
}

export const addressListSchema = z
  .string()
  .max(2000)
  .transform(list)
  .pipe(z.array(emailSchema).max(10, 'Como mucho 10 direcciones.'));

export const aliasListSchema = z
  .string()
  .max(1000)
  .transform(list)
  .pipe(z.array(localPartSchema).max(20, 'Como mucho 20 alias.'));

const checkbox = z
  .union([z.literal('on'), z.literal('true'), z.literal('1'), z.literal(''), z.literal('false'), z.literal('0'), z.undefined(), z.null()])
  .transform(v => v === 'on' || v === 'true' || v === '1');

export { checkbox as checkboxSchema };

export const ftpLoginSchema = z
  .string()
  .trim()
  .toLowerCase()
  .regex(/^[a-z][a-z0-9_.-]{2,31}$/, 'Entre 3 y 32 caracteres: empieza por una letra; luego letras, números, puntos, guiones o guiones bajos.');

/** Carpeta dentro del alojamiento: `/httpdocs`, `/httpdocs/tienda`… Nunca `..`. */
export const homePathSchema = z
  .string()
  .trim()
  .max(200)
  .transform(v => (v.startsWith('/') ? v : `/${v}`).replace(/\/+$/, '') || '/')
  .refine(v => /^\/[a-zA-Z0-9._\-/]*$/.test(v), 'Solo letras, números, puntos, guiones y barras.')
  .refine(v => !v.split('/').some(seg => seg === '..' || seg === '.') && !v.includes('//'), 'Ruta no válida.');

export const databaseNameSchema = z
  .string()
  .trim()
  .regex(/^[a-zA-Z][a-zA-Z0-9_]{2,63}$/, 'Entre 3 y 64 caracteres: empieza por una letra; luego letras, números o guiones bajos.');

export const databaseLoginSchema = z
  .string()
  .trim()
  .regex(/^[a-zA-Z][a-zA-Z0-9_]{2,31}$/, 'Entre 3 y 32 caracteres: empieza por una letra; luego letras, números o guiones bajos.');

export const idSchema = z.coerce.number().int().positive().max(2_147_483_647);

export const subdomainLabelSchema = z
  .string()
  .trim()
  .toLowerCase()
  .regex(/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/, 'Solo letras, números y guiones (sin empezar ni acabar en guion).')
  .refine(v => v !== 'www' && v !== 'webmail' && v !== 'mail' && v !== 'ftp', 'Ese nombre lo reserva el servidor.');

export const domainNameSchema = z
  .string()
  .trim()
  .toLowerCase()
  .max(253)
  .regex(/^(?=.{4,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/, 'Escribe un dominio válido, como mitienda.es.');

export const wpPathSchema = z
  .string()
  .trim()
  .max(40)
  .regex(/^[a-zA-Z0-9_-]*$/, 'Solo letras, números, guiones y guiones bajos (una carpeta, sin barras).')
  .transform(v => (v === '' ? '/' : `/${v}`));

export const WP_LANGUAGES = [
  { value: 'es_ES', label: 'Español' },
  { value: 'ca', label: 'Català' },
  { value: 'gl_ES', label: 'Galego' },
  { value: 'eu', label: 'Euskara' },
  { value: 'en_US', label: 'English' },
] as const;

export const wpInstallSchema = z.object({
  path: wpPathSchema,
  // Sin «-» al principio: en la CLI de WP Toolkit un valor así se leería como otra opción.
  title: trimmed(100).min(2, 'Ponle un título a la web.').regex(/^[^\u0000-\u001f\u007f]+$/, 'Título no válido.').refine(v => !v.startsWith('-'), 'El título no puede empezar por un guion.'),
  adminUser: z
    .string()
    .trim()
    .regex(/^[a-zA-Z0-9_.@-]{3,40}$/, 'Entre 3 y 40 caracteres: letras, números, puntos, guiones o @.')
    .refine(v => !v.startsWith('-'), 'No puede empezar por un guion.')
    .refine(v => !['admin', 'administrator', 'root', 'wordpress'].includes(v.toLowerCase()), 'Elige un usuario menos previsible que «admin».'),
  adminEmail: emailSchema,
  adminPassword: passwordSchema,
  language: z.enum(WP_LANGUAGES.map(l => l.value) as [string, ...string[]]).default('es_ES'),
});

export const MEMORY_LIMITS = ['128M', '256M', '512M', '1024M'] as const;
export const UPLOAD_SIZES = ['8M', '32M', '64M', '128M', '256M', '512M'] as const;

function sizeMb(v: string): number {
  return Number(v.replace(/M$/, ''));
}

export const phpSettingsSchema = z
  .object({
    version: z.string().regex(/^\d\.\d{1,2}$/, 'Versión no válida.'),
    memoryLimit: z.enum(MEMORY_LIMITS),
    maxExecutionTime: z.coerce.number().int().min(30, 'Mínimo 30 segundos.').max(600, 'Máximo 600 segundos.'),
    uploadMaxFilesize: z.enum(UPLOAD_SIZES),
    postMaxSize: z.enum(UPLOAD_SIZES),
  })
  .refine(v => sizeMb(v.postMaxSize) >= sizeMb(v.uploadMaxFilesize), { message: 'El tamaño máximo del envío tiene que ser igual o mayor que el del fichero.', path: ['postMaxSize'] });

export const protectedPathSchema = z
  .string()
  .trim()
  .max(120)
  .transform(v => `/${v.replace(/^\/+/, '').replace(/\/+$/, '')}`)
  .refine(v => /^\/[a-zA-Z0-9._-]+(?:\/[a-zA-Z0-9._-]+)*$/.test(v), 'Escribe una carpeta, como /admin o /privado/informes.')
  .refine(v => !v.split('/').some(seg => seg === '..' || seg === '.'), 'Ruta no válida.');

export const realmSchema = trimmed(60).min(1, 'Escribe el texto de la ventana de acceso.').regex(/^[^\u0000-\u001f\u007f"\\]+$/, 'Sin comillas ni caracteres especiales.');

export const protectedUserSchema = z.string().trim().regex(/^[a-zA-Z0-9_.-]{3,32}$/, 'Entre 3 y 32 caracteres: letras, números, puntos o guiones.');

/** Mensajes de zod por campo (el primero de cada uno). */
export function fieldErrors(error: z.ZodError): Record<string, string> {
  const out: Record<string, string> = {};
  for (const issue of error.issues) {
    const key = String(issue.path[0] ?? 'form');
    if (!out[key]) out[key] = issue.message;
  }
  return out;
}
