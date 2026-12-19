import { ProviderError, isProviderError, type ProviderErrorKind, type ProviderName } from '../providers/errors';

/**
 * `ProviderError` aunque venga de otra copia del módulo.
 *
 * Next compila las páginas y los Route Handlers en capas distintas, cada una con su copia de
 * `server/providers/errors.ts`; el registro de proveedores vive en `globalThis` y lo crea la primera capa
 * que lo usa. Un error lanzado por el WHMCS (real o simulado) creado en la otra capa no pasa
 * `instanceof ProviderError`. Aquí se reconoce por su forma y se reconstruye para tener su
 * `customerMessage`. (Comprobado con `next start`: un `writes_disabled` salía como error genérico.)
 */
export function providerErrorOf(error: unknown): ProviderError | null {
  if (isProviderError(error)) return error;
  if (!(error instanceof Error) || error.name !== 'ProviderError') return null;
  const e = error as Error & { provider?: unknown; action?: unknown; kind?: unknown; httpStatus?: unknown; correlationId?: unknown };
  if (typeof e.kind !== 'string' || typeof e.provider !== 'string') return null;
  return new ProviderError(e.message, {
    provider: e.provider as ProviderName,
    action: typeof e.action === 'string' ? e.action : '',
    kind: e.kind as ProviderErrorKind,
    httpStatus: typeof e.httpStatus === 'number' ? e.httpStatus : undefined,
    correlationId: typeof e.correlationId === 'string' ? e.correlationId : undefined,
  });
}

/** Texto para el cliente a partir de cualquier error (nunca el mensaje interno del proveedor). */
export function supportCustomerMessage(error: unknown): string {
  return providerErrorOf(error)?.customerMessage ?? 'Ha ocurrido un error inesperado. Inténtalo de nuevo o abre un ticket.';
}
