import { notConfigured, type ProviderName } from './errors';

/**
 * Proveedor «sin configurar»: un objeto con la forma de la interfaz `T` en el que CUALQUIER método lanza
 * `ProviderError` de tipo `not_configured` (sin hacer ninguna llamada). Se usa mientras no haya
 * credenciales o mientras el cliente real no esté escrito; el panel lo traduce en «todavía no disponible».
 *
 * `fixed` son las propiedades que no son métodos (nombre, capacidades…), que sí se leen sin error.
 */
export function notConfiguredProvider<T extends object>(provider: ProviderName, fixed: Partial<T>, why?: string): T {
  return new Proxy(fixed as T, {
    get(target, prop, receiver) {
      if (typeof prop === 'symbol' || prop in target) return Reflect.get(target, prop, receiver);
      if (prop === 'then') return undefined; // que no parezca una promesa
      return async () => {
        throw notConfigured(provider, prop, why);
      };
    },
  });
}
