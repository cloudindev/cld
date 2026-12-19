/**
 * Validaciones españolas reutilizables (NIF/NIE/CIF, código postal, teléfono). Sin E/S; probadas en
 * es.test.ts. La validación VIES de NIF-IVA europeos es otra cosa (área «cuenta»).
 */

const NIF_LETTERS = 'TRWAGMYFPDXBNJZSQVHLCKE';

export function isValidNif(value: string): boolean {
  const v = value.toUpperCase().replace(/[\s-]/g, '');
  const m = /^(\d{8})([A-Z])$/.exec(v);
  return !!m && NIF_LETTERS[Number(m[1]) % 23] === m[2];
}

export function isValidNie(value: string): boolean {
  const v = value.toUpperCase().replace(/[\s-]/g, '');
  const m = /^([XYZ])(\d{7})([A-Z])$/.exec(v);
  if (!m) return false;
  const num = Number(`${'XYZ'.indexOf(m[1]!)}${m[2]}`);
  return NIF_LETTERS[num % 23] === m[3];
}

export function isValidCif(value: string): boolean {
  const v = value.toUpperCase().replace(/[\s-]/g, '');
  const m = /^([ABCDEFGHJNPQRSUVW])(\d{7})([0-9A-J])$/.exec(v);
  if (!m) return false;
  const digits = m[2]!.split('').map(Number);
  let even = 0;
  let odd = 0;
  digits.forEach((d, i) => {
    if (i % 2 === 1) even += d;
    else {
      const x = d * 2;
      odd += Math.floor(x / 10) + (x % 10);
    }
  });
  const control = (10 - ((even + odd) % 10)) % 10;
  const letter = 'JABCDEFGHI'[control];
  const c = m[3]!;
  const first = m[1]!;
  if ('PQRSNW'.includes(first)) return c === letter;
  if ('ABEH'.includes(first)) return c === String(control);
  return c === String(control) || c === letter;
}

/** NIF, NIE o CIF español. */
export function isValidSpanishTaxId(value: string): boolean {
  return isValidNif(value) || isValidNie(value) || isValidCif(value);
}

export function isValidSpanishPostcode(value: string): boolean {
  const m = /^(\d{2})\d{3}$/.exec(value.trim());
  return !!m && Number(m[1]) >= 1 && Number(m[1]) <= 52;
}

/** Teléfono en el formato de WHMCS (`+34.600000000`) a partir de lo que escriba el cliente. */
export function toWhmcsPhone(value: string, defaultPrefix = '34'): string | null {
  const digits = value.replace(/[^\d+]/g, '');
  if (digits === '') return null;
  if (digits.startsWith('+')) {
    const rest = digits.slice(1);
    if (rest.startsWith(defaultPrefix) && rest.length === defaultPrefix.length + 9) return `+${defaultPrefix}.${rest.slice(defaultPrefix.length)}`;
    return rest.length >= 8 && rest.length <= 15 ? `+${rest}` : null;
  }
  if (digits.startsWith('00')) return toWhmcsPhone(`+${digits.slice(2)}`, defaultPrefix);
  return /^\d{9}$/.test(digits) ? `+${defaultPrefix}.${digits}` : null;
}
