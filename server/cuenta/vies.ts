import { formatVatNumber, isValidVatShape, vatBody, vatCountryOf } from './vat';

/**
 * Comprobación de un NIF-IVA en VIES (copiado de OLA src/server/auth/vies.ts). VIES es una fachada sobre 27
 * registros nacionales y a menudo va lenta o a medias: 5 s como mucho, sin reintentos, y un veredicto
 * «unavailable» que no bloquea nada. Se usa la API REST oficial de la Comisión Europea (sin SOAP).
 *
 * Nunca lanza. Nunca registra el número completo (es un dato del cliente).
 */

export const VIES_ENDPOINT = 'https://ec.europa.eu/taxation_customs/vies/rest-api/ms';
const TIMEOUT_MS = 5000;

export type ViesStatus = 'valid' | 'invalid' | 'unavailable' | 'bad_shape';

export interface ViesResult {
  status: ViesStatus;
  /** Nombre registrado, si el país lo publica. */
  name: string | null;
  /** El número tal como se consultó, p. ej. `ESB00000001`. */
  queried: string;
  /** Motivo técnico corto cuando no se pudo concluir (solo para registros). */
  detail?: string;
}

interface ViesResponse {
  valid?: boolean;
  name?: string | null;
  userError?: string | null;
}

export type ViesChecker = (country: string, vatNumber: string) => Promise<ViesResult>;

export function createViesChecker(fetchImpl: typeof fetch = globalThis.fetch.bind(globalThis)): ViesChecker {
  return async (countryCode, vatNumber) => {
    const country = vatCountryOf(countryCode);
    const number = vatBody(countryCode, vatNumber);
    const queried = formatVatNumber(countryCode, vatNumber);
    if (!isValidVatShape(countryCode, vatNumber)) return { status: 'bad_shape', name: null, queried };
    try {
      const response = await fetchImpl(`${VIES_ENDPOINT}/${encodeURIComponent(country)}/vat/${encodeURIComponent(number)}`, {
        method: 'GET',
        headers: { accept: 'application/json' },
        cache: 'no-store',
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      if (!response.ok) return { status: 'unavailable', name: null, queried, detail: `vies http ${response.status}` };
      const payload = (await response.json()) as ViesResponse;
      if (payload.userError && payload.userError !== 'VALID' && payload.userError !== 'INVALID') {
        // MS_UNAVAILABLE, MS_MAX_CONCURRENT_REQ, TIMEOUT, SERVICE_UNAVAILABLE…
        return { status: 'unavailable', name: null, queried, detail: payload.userError.slice(0, 40) };
      }
      if (payload.valid !== true) return { status: 'invalid', name: null, queried };
      return { status: 'valid', name: cleanField(payload.name), queried };
    } catch (error) {
      return { status: 'unavailable', name: null, queried, detail: error instanceof Error ? error.name : 'error' };
    }
  };
}

/**
 * VIES simulado (modo demo y pruebas de extremo a extremo): no sale a Internet. Un número con seis ceros
 * seguidos «no existe»; el resto, válido.
 */
export const mockViesChecker: ViesChecker = async (country, vatNumber) => {
  const queried = formatVatNumber(country, vatNumber);
  if (!isValidVatShape(country, vatNumber)) return { status: 'bad_shape', name: null, queried };
  return /000000/.test(queried) ? { status: 'invalid', name: null, queried } : { status: 'valid', name: 'EMPRESA DEMO', queried };
};

/** VIES rellena con `---` lo que no publica. */
function cleanField(value: string | null | undefined): string | null {
  if (!value) return null;
  const trimmed = value.trim();
  return trimmed.length === 0 || /^-+$/.test(trimmed) ? null : trimmed;
}
