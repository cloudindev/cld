import { z } from 'zod';
import { envFlag, withoutEmptyValues } from '../../env';
import { MockInfra } from './mock';
import { NoInfra } from './none';
import type { InfraProvider } from './types';

/**
 * Configuración del proveedor de infraestructura (área «baremetal»). Variables propias, leídas aquí para no
 * tocar el contrato común de `server/env.ts`:
 *  - INFRA_PROVIDER = none | mock. Sin valor: `mock` si USE_MOCK_PROVIDERS=true, si no `none`.
 *    En producción, por tanto, `none`: cada gestión de VPS o dedicado es un ticket.
 *  - INFRA_WRITE_ENABLED: escrituras del proveedor REAL (cuando exista). Apagado por defecto.
 *  - MOCK_WRITES_DISABLED=true: el simulado se comporta como con las escrituras apagadas.
 */

const schema = z.object({
  INFRA_PROVIDER: z.enum(['none', 'mock']).optional(),
  INFRA_WRITE_ENABLED: envFlag,
  USE_MOCK_PROVIDERS: envFlag,
  MOCK_WRITES_DISABLED: envFlag,
});

export interface InfraConfig {
  provider: 'none' | 'mock';
  writeEnabled: boolean;
}

export function infraConfig(source: Record<string, string | undefined> = process.env): InfraConfig {
  const parsed = schema.safeParse(withoutEmptyValues(source));
  if (!parsed.success) throw new Error(`Variables de entorno no válidas: ${parsed.error.issues.map(i => i.path.join('.')).join(', ')}`);
  const e = parsed.data;
  const provider = e.INFRA_PROVIDER ?? (e.USE_MOCK_PROVIDERS ? 'mock' : 'none');
  return { provider, writeEnabled: provider === 'mock' ? !e.MOCK_WRITES_DISABLED : e.INFRA_WRITE_ENABLED };
}

export function buildInfra(config: InfraConfig): InfraProvider {
  if (config.provider === 'mock') return new MockInfra({ writeEnabled: config.writeEnabled });
  return new NoInfra();
}

const g = globalThis as unknown as { __cloudinInfra?: { key: string; provider: InfraProvider } };

/** Proveedor único por proceso (el simulado conserva su estado entre peticiones y recargas). */
export function cachedInfra(): InfraProvider {
  const config = infraConfig();
  const key = JSON.stringify(config);
  if (!g.__cloudinInfra || g.__cloudinInfra.key !== key) g.__cloudinInfra = { key, provider: buildInfra(config) };
  return g.__cloudinInfra.provider;
}

/** Para pruebas: descarta el proveedor (y el estado del simulado). */
export function resetInfra(): void {
  g.__cloudinInfra = undefined;
}
