import { isValidSpanishTaxId } from '../validation/es';

/**
 * Forma de los NIF-IVA europeos (copiado de OLA packages/core/src/identity/vat.ts). Puro: solo dice si el
 * número PUEDE existir en ese país. Que exista y sea de quien dice lo responde VIES (vies.ts).
 */

const VAT_PATTERNS: Record<string, RegExp> = {
  AT: /^U[0-9]{8}$/,
  BE: /^[01][0-9]{9}$/,
  BG: /^[0-9]{9,10}$/,
  CY: /^[0-9]{8}[A-Z]$/,
  CZ: /^[0-9]{8,10}$/,
  DE: /^[0-9]{9}$/,
  DK: /^[0-9]{8}$/,
  EE: /^[0-9]{9}$/,
  EL: /^[0-9]{9}$/,
  ES: /^[0-9A-Z][0-9]{7}[0-9A-Z]$/,
  FI: /^[0-9]{8}$/,
  FR: /^[0-9A-Z]{2}[0-9]{9}$/,
  HR: /^[0-9]{11}$/,
  HU: /^[0-9]{8}$/,
  IE: /^(?:[0-9]{7}[A-W]|[0-9][A-Z*+][0-9]{5}[A-W]|[0-9]{7}[A-W][A-I])$/,
  IT: /^[0-9]{11}$/,
  LT: /^(?:[0-9]{9}|[0-9]{12})$/,
  LU: /^[0-9]{8}$/,
  LV: /^[0-9]{11}$/,
  MT: /^[0-9]{8}$/,
  NL: /^[0-9]{9}B[0-9]{2}$/,
  PL: /^[0-9]{10}$/,
  PT: /^[0-9]{9}$/,
  RO: /^[0-9]{2,10}$/,
  SE: /^[0-9]{12}$/,
  SI: /^[0-9]{8}$/,
  SK: /^[0-9]{10}$/,
  XI: /^(?:[0-9]{9}|[0-9]{12}|GD[0-9]{3}|HA[0-9]{3})$/,
};

/** Países (código ISO) de la UE: los que VIES puede comprobar. Grecia es `GR` en ISO y `EL` en el IVA. */
export const EU_COUNTRIES: readonly string[] = Object.keys(VAT_PATTERNS).map(c => (c === 'EL' ? 'GR' : c)).filter(c => c !== 'XI');

export function isEuCountry(country: string): boolean {
  return EU_COUNTRIES.includes(country.trim().toUpperCase());
}

export function vatCountryOf(countryCode: string): string {
  const upper = countryCode.trim().toUpperCase();
  return upper === 'GR' ? 'EL' : upper;
}

export function compactTaxId(raw: string): string {
  return raw.replace(/[\s.\-/]/g, '').toUpperCase();
}

/**
 * Separa el cuerpo del NIF-IVA del prefijo de país si lo lleva (`FR12345678901` en Francia → `12345678901`;
 * `B00000001` en España → igual).
 */
export function vatBody(country: string, raw: string): string {
  const vc = vatCountryOf(country);
  const compact = compactTaxId(raw);
  return compact.startsWith(vc) && VAT_PATTERNS[vc]?.test(compact.slice(2)) ? compact.slice(2) : compact;
}

export function isValidVatShape(countryCode: string, number: string): boolean {
  const country = vatCountryOf(countryCode);
  const pattern = VAT_PATTERNS[country];
  if (!pattern) return false;
  const body = vatBody(countryCode, number);
  if (country === 'ES') return isValidSpanishTaxId(body);
  return pattern.test(body);
}

export function formatVatNumber(countryCode: string, number: string): string {
  return `${vatCountryOf(countryCode)}${vatBody(countryCode, number)}`;
}
