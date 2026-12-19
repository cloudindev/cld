import 'server-only';
import { sql } from 'drizzle-orm';
import { db } from '../db';
import { log } from '../log';
import { checkRateLimit, MemoryRateLimitStore, RateLimitedError, rateLimitKey, type RateLimitName, type RateLimitStore } from './rate-limit';

/** Contador en Postgres: un UPSERT atómico por intento. */
class PostgresRateLimitStore implements RateLimitStore {
  async hit(key: string, windowMs: number, now: number) {
    const resetAt = new Date(now + windowMs).toISOString();
    const rows = await db().execute<{ count: number; reset_at: Date | string }>(sql`
      insert into rate_limits (key, count, reset_at) values (${key}, 1, ${resetAt}::timestamptz)
      on conflict (key) do update set
        count = case when rate_limits.reset_at <= now() then 1 else rate_limits.count + 1 end,
        reset_at = case when rate_limits.reset_at <= now() then excluded.reset_at else rate_limits.reset_at end
      returning count, reset_at`);
    const row = rows[0];
    return { count: Number(row?.count ?? 1), resetAt: new Date(row?.reset_at ?? resetAt).getTime() };
  }

  async reset(key: string) {
    await db().execute(sql`delete from rate_limits where key = ${key}`);
  }
}

const memory = new MemoryRateLimitStore();
const store: RateLimitStore = process.env.DATABASE_URL ? new PostgresRateLimitStore() : memory;

/**
 * Pruebas de extremo a extremo: con el WHMCS SIMULADO y RATE_LIMITS_RELAXED=true los límites se multiplican
 * por 100 (las pruebas inician sesión muchas veces desde la misma IP). Con el WHMCS real no tiene efecto.
 */
function relaxed(): boolean {
  const mockWhmcs = process.env.MOCK_WHMCS === 'true' || (process.env.USE_MOCK_PROVIDERS === 'true' && process.env.MOCK_WHMCS !== 'false');
  return mockWhmcs && process.env.RATE_LIMITS_RELAXED === 'true';
}

/** Cuenta un intento y lanza `RateLimitedError` si se ha pasado del límite. Si la base de datos falla, usa memoria. */
export async function enforceRateLimit(name: RateLimitName, key: string): Promise<void> {
  let result;
  const factor = relaxed() ? 100 : 1;
  try {
    result = await checkRateLimit(store, name, key, Date.now(), factor);
  } catch (error) {
    log.warn('rate_limit.store_failed', { name, message: error instanceof Error ? error.name : 'error' });
    result = await checkRateLimit(memory, name, key, Date.now(), factor);
  }
  if (!result.allowed) throw new RateLimitedError(result.retryAfterSeconds);
}

/** Tras un acierto (p. ej. login correcto) se vacía el contador para no castigar un error de tecleo. */
export async function clearRateLimit(name: RateLimitName, key: string): Promise<void> {
  await store.reset(rateLimitKey(name, key)).catch(() => undefined);
}
