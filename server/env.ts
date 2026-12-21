import { z } from 'zod';

/**
 * Contrato de variables de entorno del servidor (panel, acceso y compra).
 *
 * Todo lo de aquí es SOLO de servidor: no se importa desde un Client Component. Los valores se leen
 * de `.env.local` en local y de las variables de entorno del proyecto en Vercel. Los nombres, sin valores,
 * están en `.env.example`.
 */

/**
 * Interruptor estricto. `z.coerce.boolean()` NO sirve: `Boolean("false")` es true y encendería un
 * interruptor de escritura. Solo "true"/"1" encienden; "false"/"0"/vacío apagan; lo demás falla.
 */
export const envFlag = z
  .enum(['true', 'false', '1', '0', ''])
  .optional()
  .transform(value => value === 'true' || value === '1');

/** Ajuste por proveedor: sin valor sigue a USE_MOCK_PROVIDERS. Mismos valores estrictos que `envFlag`. */
export const overrideFlag = z
  .enum(['true', 'false', '1', '0'])
  .optional()
  .transform(value => (value === undefined ? undefined : value === 'true' || value === '1'));

const serverSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),

  /** Supabase, pooler en modo transacción (6543). La app lo usa con `prepare: false`. */
  DATABASE_URL: z.string().min(1).optional(),
  /** Supabase, sesión (5432). Solo para migraciones (drizzle-kit). */
  DIRECT_URL: z.string().min(1).optional(),
  /** Clave para firmar cookies y cifrar secretos TOTP. Mínimo 32 caracteres. */
  AUTH_SECRET: z.string().min(32).optional(),
  /** Origen público de la web (para comprobar el Origin de las peticiones). Por defecto https://cloudin.pro */
  APP_URL: z.string().url().default('https://cloudin.pro'),

  WHMCS_API_URL: z.string().url().optional(),
  WHMCS_IDENTIFIER: z.string().optional(),
  WHMCS_SECRET: z.string().optional(),
  /** Reenviador de IP fija: Vercel no tiene IP de salida fija y WHMCS solo admite IPs en lista blanca. */
  WHMCS_PROXY_URL: z.string().url().optional(),
  WHMCS_PROXY_TOKEN: z.string().min(16).optional(),
  /** URL pública del área de cliente de WHMCS (enlaces de respaldo). */
  WHMCS_CLIENT_AREA_URL: z.string().url().default('https://panel.cloudin.pro'),

  /** Interruptores de escritura: apagados salvo "true" explícito. */
  WHMCS_WRITE_ENABLED: envFlag,
  /** Solo los tickets (OpenTicket, AddTicketReply, UpdateTicket para cerrar) aunque WHMCS_WRITE_ENABLED esté apagado. */
  WHMCS_TICKETS_WRITE_ENABLED: envFlag,
  PLESK_WRITE_ENABLED: envFlag,
  REGISTRAR_WRITE_ENABLED: envFlag,

  /** Plesk: JSON con los servidores, p. ej. [{"id":1,"host":"s1.cloudinhosting.com","apiKey":"…"}] */
  PLESK_SERVERS: z.string().optional(),

  DONDOMINIO_API_USER: z.string().optional(),
  DONDOMINIO_API_PASSWORD: z.string().optional(),
  DONDOMINIO_API_URL: z.string().url().default('https://simple-api.dondominio.net'),

  DINAHOSTING_USER: z.string().optional(),
  DINAHOSTING_PASSWORD: z.string().optional(),
  DINAHOSTING_API_URL: z.string().url().default('https://dinahosting.com/special/api.php'),

  STRIPE_SECRET_KEY: z.string().optional(),
  NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY: z.string().optional(),

  /** Proveedores simulados (en memoria). Cada MOCK_* fuerza uno concreto en un sentido u otro. */
  USE_MOCK_PROVIDERS: envFlag,
  MOCK_WHMCS: overrideFlag,
  MOCK_PLESK: overrideFlag,
  MOCK_DONDOMINIO: overrideFlag,
  MOCK_DINAHOSTING: overrideFlag,
  MOCK_STRIPE: overrideFlag,
});

export type ServerEnv = z.infer<typeof serverSchema>

/** `KEY=` en un .env significa «sin valor»: sin esto, una copia de .env.example no validaría. */
export function withoutEmptyValues(source: Record<string, string | undefined>): Record<string, string> {
  const result: Record<string, string> = {};
  for (const [key, value] of Object.entries(source)) {
    if (value !== undefined && value.trim() !== '') result[key] = value;
  }
  return result;
}

let cached: ServerEnv | null = null;

/** Entorno validado. Falla en el primer uso si algo no cuadra (mejor ruidoso que a medias). */
export function env(): ServerEnv {
  if (cached) return cached;
  const parsed = serverSchema.safeParse(withoutEmptyValues(process.env));
  if (!parsed.success) {
    const wrong = parsed.error.issues.map(issue => issue.path.join('.')).join(', ');
    throw new Error(`Variables de entorno no válidas: ${wrong}`);
  }
  cached = parsed.data;
  return cached;
}

/** Para pruebas: vuelve a leer process.env en la siguiente llamada. */
export function resetEnvCache(): void {
  cached = null;
}

/** Lee una variable obligatoria o falla con un mensaje claro (sin imprimir su valor). */
export function requireEnv<K extends keyof ServerEnv>(key: K): NonNullable<ServerEnv[K]> {
  const value = env()[key];
  if (value === undefined || value === null || value === '') throw new Error(`Falta la variable de entorno ${String(key)}`);
  return value as NonNullable<ServerEnv[K]>;
}

export type MockableProvider = 'whmcs' | 'plesk' | 'dondominio' | 'dinahosting' | 'stripe';

/** ¿Este proveedor va simulado? El MOCK_* concreto manda; si no hay, USE_MOCK_PROVIDERS. */
export function isMocked(provider: MockableProvider, e: ServerEnv = env()): boolean {
  const override = {
    whmcs: e.MOCK_WHMCS,
    plesk: e.MOCK_PLESK,
    dondominio: e.MOCK_DONDOMINIO,
    dinahosting: e.MOCK_DINAHOSTING,
    stripe: e.MOCK_STRIPE,
  }[provider];
  return override ?? e.USE_MOCK_PROVIDERS;
}
