/**
 * IBAN (ISO 13616): longitud por país y dígito de control (mod 97). Puro; probado en iban.test.ts.
 * El IBAN completo solo pasa por el servidor una vez, camino de WHMCS (AddPayMethod): nunca se guarda en
 * la base de datos del panel, no se registra y al navegador solo vuelven los 4 últimos dígitos.
 */

/** Longitud del IBAN en los países SEPA. */
const IBAN_LENGTH: Record<string, number> = {
  AD: 24, AT: 20, BE: 16, BG: 22, CH: 21, CY: 28, CZ: 24, DE: 22, DK: 18, EE: 20, ES: 24, FI: 18, FR: 27, GB: 22, GI: 23, GR: 27,
  HR: 21, HU: 28, IE: 22, IS: 26, IT: 27, LI: 21, LT: 20, LU: 20, LV: 21, MC: 27, MT: 31, NL: 18, NO: 15, PL: 28, PT: 25, RO: 24,
  SE: 24, SI: 19, SK: 24, SM: 27, VA: 22,
};

export function normalizeIban(raw: string): string {
  return raw.replace(/[\s-]/g, '').toUpperCase();
}

/** Resto mod 97 del IBAN reordenado, calculado a trozos (no cabe en un número). */
function mod97(iban: string): number {
  const rearranged = iban.slice(4) + iban.slice(0, 4);
  let remainder = 0;
  for (const ch of rearranged) {
    const code = ch >= 'A' && ch <= 'Z' ? String(ch.charCodeAt(0) - 55) : ch;
    for (const digit of code) remainder = (remainder * 10 + Number(digit)) % 97;
  }
  return remainder;
}

export function isValidIban(raw: string): boolean {
  const iban = normalizeIban(raw);
  if (!/^[A-Z]{2}\d{2}[A-Z0-9]{8,30}$/.test(iban)) return false;
  const expected = IBAN_LENGTH[iban.slice(0, 2)];
  if (!expected || iban.length !== expected) return false;
  return mod97(iban) === 1;
}

/** `ES91 2100 0418 4502 0005 1332` → `ES91 •••• 1332`. */
export function maskIban(raw: string): string {
  const iban = normalizeIban(raw);
  return iban.length < 8 ? '••••' : `${iban.slice(0, 4)} •••• ${iban.slice(-4)}`;
}
