import { isProviderError } from '../providers/errors';

/** Para las pruebas: el `kind` del ProviderError que lanza la promesa, null si no lanza, 'other' si es otro error. */
export async function kindOf(promise: Promise<unknown>): Promise<string | null> {
  try {
    await promise;
    return null;
  } catch (error) {
    return isProviderError(error) ? error.kind : 'other';
  }
}
