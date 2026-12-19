/**
 * IVA ESTIMADO de la compra. La factura definitiva la hace WHMCS con sus reglas de impuestos; esto solo
 * sirve para enseñar un total aproximado antes de pedir (y se dice en pantalla). Reglas:
 *  - España peninsular y Baleares: 21 %.
 *  - Canarias (CP 35/38), Ceuta (51) y Melilla (52): sin IVA (no sujeto).
 *  - Empresa de otro país de la UE con NIF-IVA: sin IVA (inversión del sujeto pasivo).
 *  - Particular de otro país de la UE: 21 % (estimación; WHMCS aplica la regla que tenga configurada).
 *  - Fuera de la UE: sin IVA (exportación de servicios).
 */

export const SPAIN_VAT_RATE = 21;

export const EU_COUNTRIES = ['AT', 'BE', 'BG', 'CY', 'CZ', 'DE', 'DK', 'EE', 'ES', 'FI', 'FR', 'GR', 'HR', 'HU', 'IE', 'IT', 'LT', 'LU', 'LV', 'MT', 'NL', 'PL', 'PT', 'RO', 'SE', 'SI', 'SK'] as const;

export function isEuCountry(country: string): boolean {
  return (EU_COUNTRIES as readonly string[]).includes(country.toUpperCase());
}

export interface TaxSubject {
  country: string;
  postcode: string;
  taxId: string | null;
}

export interface TaxEstimate {
  /** Porcentaje (21 o 0). */
  rate: number;
  taxCents: number;
  note: string;
}

export function estimateTax(subject: TaxSubject, subtotalCents: number): TaxEstimate {
  const country = subject.country.toUpperCase();
  const postcode = subject.postcode.trim();
  const at = (rate: number, note: string): TaxEstimate => ({ rate, taxCents: Math.round((subtotalCents * rate) / 100), note });
  if (country === 'ES') {
    if (/^(35|38)\d{3}$/.test(postcode)) return at(0, 'Canarias: operación no sujeta a IVA.');
    if (/^(51|52)\d{3}$/.test(postcode)) return at(0, 'Ceuta y Melilla: operación no sujeta a IVA.');
    return at(SPAIN_VAT_RATE, 'IVA del 21 %.');
  }
  if (isEuCountry(country)) {
    if (subject.taxId && looksLikeEuVat(country, subject.taxId)) return at(0, 'Empresa de la UE con NIF-IVA: inversión del sujeto pasivo.');
    return at(SPAIN_VAT_RATE, 'IVA del 21 % (estimado).');
  }
  return at(0, 'Fuera de la UE: sin IVA.');
}

/** Formato de NIF-IVA por país (sin consultar VIES). `ES` también acepta NIF/CIF con o sin prefijo. */
const VAT_PATTERNS: Record<string, RegExp> = {
  AT: /^U\d{8}$/,
  BE: /^[01]\d{9}$/,
  BG: /^\d{9,10}$/,
  CY: /^\d{8}[A-Z]$/,
  CZ: /^\d{8,10}$/,
  DE: /^\d{9}$/,
  DK: /^\d{8}$/,
  EE: /^\d{9}$/,
  EL: /^\d{9}$/,
  ES: /^[A-Z0-9]\d{7}[A-Z0-9]$/,
  FI: /^\d{8}$/,
  FR: /^[A-HJ-NP-Z0-9]{2}\d{9}$/,
  HR: /^\d{11}$/,
  HU: /^\d{8}$/,
  IE: /^\d[A-Z0-9+*]\d{5}[A-Z]{1,2}$/,
  IT: /^\d{11}$/,
  LT: /^(\d{9}|\d{12})$/,
  LU: /^\d{8}$/,
  LV: /^\d{11}$/,
  MT: /^\d{8}$/,
  NL: /^\d{9}B\d{2}$/,
  PL: /^\d{10}$/,
  PT: /^\d{9}$/,
  RO: /^\d{2,10}$/,
  SE: /^\d{12}$/,
  SI: /^\d{8}$/,
  SK: /^\d{10}$/,
};

/** Normaliza un NIF-IVA: mayúsculas, sin espacios, puntos ni guiones. */
export function normalizeVat(value: string): string {
  return value.toUpperCase().replace(/[\s.\-_/]/g, '');
}

/** ¿Tiene forma de NIF-IVA del país (con prefijo de país opcional; Grecia usa `EL`)? */
export function looksLikeEuVat(country: string, value: string): boolean {
  const c = country.toUpperCase() === 'GR' ? 'EL' : country.toUpperCase();
  const pattern = VAT_PATTERNS[c];
  if (!pattern) return false;
  let v = normalizeVat(value);
  if (v.startsWith(c)) v = v.slice(c.length);
  else if (c === 'EL' && v.startsWith('GR')) v = v.slice(2);
  return pattern.test(v);
}
