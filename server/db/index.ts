import 'server-only';
import { drizzle } from 'drizzle-orm/postgres-js';
import postgres from 'postgres';
import * as schema from './schema';

export * from './schema';
export { schema };

export type Database = ReturnType<typeof createDatabase>;

/**
 * Supabase Postgres. En Vercel la URL es la del pooler en modo transacción (puerto 6543), que no admite
 * sentencias preparadas: de ahí `prepare: false`. Cada instancia mantiene un grupo pequeño de conexiones.
 */
export function createDatabase(connectionString: string, options: { max?: number } = {}) {
  if (!connectionString) throw new Error('Falta DATABASE_URL');
  const client = postgres(connectionString, { prepare: false, max: options.max ?? 5, idle_timeout: 20 });
  return drizzle(client, { schema });
}

const globalForDb = globalThis as unknown as { __cloudinDb?: Database };

/** Conexión única por proceso (en desarrollo sobrevive a la recarga en caliente). */
export function db(): Database {
  if (!globalForDb.__cloudinDb) globalForDb.__cloudinDb = createDatabase(process.env.DATABASE_URL ?? '');
  return globalForDb.__cloudinDb;
}
