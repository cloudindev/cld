import { config } from 'dotenv';
import { defineConfig } from 'drizzle-kit';

// Las migraciones necesitan una conexión de sesión (DIRECT_URL, puerto 5432). DATABASE_URL es el pooler en
// modo transacción (6543), que no sirve para migrar.
config({ path: '.env.local' });

export default defineConfig({
  schema: './server/db/schema.ts',
  out: './server/db/migrations',
  dialect: 'postgresql',
  dbCredentials: { url: process.env.DIRECT_URL ?? process.env.DATABASE_URL ?? '' },
  strict: true,
  verbose: true,
});
