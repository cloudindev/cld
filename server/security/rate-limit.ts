import { sha256 } from '../crypto';

/**
 * Límites de uso en ventana fija.
 *
 * En producción el contador vive en Postgres (tabla `rate_limits`, una fila por clave, actualizada con un
 * único UPSERT atómico), así que vale para todas las instancias de Vercel. Sin base de datos (pruebas)
 * se usa la memoria del proceso. La clave se guarda como sha256: ni emails ni IPs en claro.
 */

export interface RateLimitRule {
  limit: number;
  windowMs: number;
}

export const RATE_LIMITS = {
  /** Por IP + email. */
  login: { limit: 8, windowMs: 10 * 60_000 },
  /** Por email, desde cualquier IP (fuerza bruta repartida). Holgado para no bloquear al titular. */
  loginAccount: { limit: 30, windowMs: 60 * 60_000 },
  /** Un código TOTP ya usado no vale otra vez dentro de su ventana (clave: cuenta + código). */
  totpReplay: { limit: 1, windowMs: 3 * 60_000 },
  /** Por IP, para frenar el relleno de credenciales con muchos emails. */
  loginIp: { limit: 40, windowMs: 10 * 60_000 },
  register: { limit: 5, windowMs: 60 * 60_000 },
  passwordReset: { limit: 5, windowMs: 60 * 60_000 },
  totpVerify: { limit: 8, windowMs: 10 * 60_000 },
  reauth: { limit: 8, windowMs: 10 * 60_000 },
  /** Acciones sensibles (authcode, contactos, NS, borrar buzones…), por cuenta. */
  sensitive: { limit: 20, windowMs: 60 * 60_000 },
  /** Escrituras normales del panel, por cuenta. */
  write: { limit: 120, windowMs: 10 * 60_000 },
  /** Consultas de disponibilidad de dominios, por IP. */
  domainCheck: { limit: 60, windowMs: 10 * 60_000 },
  /** Tickets nuevos y respuestas, por cuenta. */
  ticket: { limit: 20, windowMs: 60 * 60_000 },
  /** Intentos de pago de facturas (tarjeta, forma guardada, saldo), por cuenta. Área «cuenta». */
  payment: { limit: 15, windowMs: 60 * 60_000 },
  /** Consultas a VIES (NIF-IVA europeo), por cuenta. Área «cuenta». */
  vies: { limit: 20, windowMs: 60 * 60_000 },
  /** Compra: pedidos y pagos, por cuenta (área «compra»). */
  checkout: { limit: 10, windowMs: 60 * 60_000 },
  /** Compra: cambios en el carrito, por IP (área «compra»). */
  checkoutCart: { limit: 150, windowMs: 10 * 60_000 },
} as const satisfies Record<string, RateLimitRule>;

export type RateLimitName = keyof typeof RATE_LIMITS;

export interface RateLimitResult {
  allowed: boolean;
  remaining: number;
  retryAfterSeconds: number;
}

export interface RateLimitStore {
  /** Suma un intento y devuelve el total de la ventana y cuándo acaba. */
  hit(key: string, windowMs: number, now: number): Promise<{ count: number; resetAt: number }>;
  reset(key: string): Promise<void>;
}

export class MemoryRateLimitStore implements RateLimitStore {
  private windows = new Map<string, { count: number; resetAt: number }>();

  async hit(key: string, windowMs: number, now: number) {
    if (this.windows.size > 20_000) for (const [k, w] of this.windows) if (w.resetAt <= now) this.windows.delete(k);
    const w = this.windows.get(key);
    if (!w || w.resetAt <= now) {
      const fresh = { count: 1, resetAt: now + windowMs };
      this.windows.set(key, fresh);
      return { ...fresh };
    }
    w.count += 1;
    return { ...w };
  }

  async reset(key: string) {
    this.windows.delete(key);
  }
}

export function rateLimitKey(name: RateLimitName, key: string): string {
  return `${name}:${sha256(`${name}:${key.toLowerCase()}`)}`;
}

export async function checkRateLimit(store: RateLimitStore, name: RateLimitName, key: string, now = Date.now(), factor = 1): Promise<RateLimitResult> {
  const rule = RATE_LIMITS[name];
  const limit = rule.limit * factor;
  const { count, resetAt } = await store.hit(rateLimitKey(name, key), rule.windowMs, now);
  const allowed = count <= limit;
  return { allowed, remaining: Math.max(0, limit - count), retryAfterSeconds: allowed ? 0 : Math.max(1, Math.ceil((resetAt - now) / 1000)) };
}

export class RateLimitedError extends Error {
  readonly retryAfterSeconds: number;
  constructor(retryAfterSeconds: number) {
    super('demasiados intentos');
    this.name = 'RateLimitedError';
    this.retryAfterSeconds = retryAfterSeconds;
  }

  get customerMessage(): string {
    const minutes = Math.max(1, Math.ceil(this.retryAfterSeconds / 60));
    return `Demasiados intentos. Vuelve a probar dentro de ${minutes} ${minutes === 1 ? 'minuto' : 'minutos'}.`;
  }
}
