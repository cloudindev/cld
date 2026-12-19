import { domainToASCII } from 'node:url';

/**
 * Nombres de dominio de la compra: normalización (mayúsculas, `https://`, `www.`, rutas, IDN → punycode)
 * y validación de la sintaxis. Lo que no pasa por aquí no llega a WHMCS ni al registrador.
 */

export interface ParsedDomain {
  /** Nombre completo en ASCII (punycode si es IDN), en minúsculas. */
  domain: string;
  /** Primera etiqueta (`mi-empresa`). */
  sld: string;
  /** Extensión con punto, que puede tener varias etiquetas (`.es`, `.com.es`). */
  tld: string;
}

const LABEL = /^(?!-)[a-z0-9-]{1,63}(?<!-)$/;
const TLD_LABEL = /^(?:[a-z]{2,63}|xn--[a-z0-9-]{1,59})$/;

/** Quita protocolo, `www.`, ruta, puerto y espacios. Devuelve el texto en minúsculas (sin validar). */
export function cleanDomainInput(raw: string): string {
  let v = raw.trim().toLowerCase();
  v = v.replace(/^[a-z][a-z0-9+.-]*:\/\//, '');
  v = v.split(/[/?#]/)[0] ?? '';
  v = v.replace(/:\d+$/, '').replace(/\.$/, '');
  if (v.startsWith('www.')) v = v.slice(4);
  return v;
}

/** Etiqueta suelta (sin extensión) válida, p. ej. lo que se escribe en el buscador: `mi-empresa`. */
export function parseLabel(raw: string): string | null {
  const v = cleanDomainInput(raw);
  if (!v || v.includes('.')) return null;
  const ascii = domainToASCII(v);
  if (!ascii || !LABEL.test(ascii)) return null;
  return /^..--/.test(ascii) && !ascii.startsWith('xn--') ? null : ascii;
}

export function parseDomain(raw: string): ParsedDomain | null {
  const v = cleanDomainInput(raw);
  if (!v || v.length > 253 || !v.includes('.')) return null;
  const ascii = domainToASCII(v);
  if (!ascii || ascii.length > 253) return null;
  const labels = ascii.split('.');
  if (labels.length < 2 || labels.length > 4) return null;
  if (!labels.every(l => LABEL.test(l))) return null;
  // «ab--…» solo se permite como punycode (xn--).
  if (labels.some(l => /^..--/.test(l) && !l.startsWith('xn--'))) return null;
  const last = labels[labels.length - 1]!;
  if (!TLD_LABEL.test(last)) return null;
  const sld = labels[0]!;
  return { domain: ascii, sld, tld: `.${labels.slice(1).join('.')}` };
}

/**
 * Lo que escribe el visitante en el buscador → dominio a comprobar + sugerencias. Con extensión
 * (`mi-empresa.es`): ese dominio primero y el mismo nombre en las extensiones sugeridas. Sin extensión
 * (`mi-empresa`): el nombre en cada extensión sugerida. Solo extensiones que se venden (`sold`).
 */
export function searchCandidates(raw: string, sold: readonly string[], suggested: readonly string[], max = 6): { primary: ParsedDomain | null; candidates: ParsedDomain[] } {
  const soldSet = new Set(sold.map(t => t.toLowerCase()));
  const parsed = parseDomain(raw);
  const label = parsed?.sld ?? parseLabel(raw);
  if (!label) return { primary: null, candidates: [] };
  const out: ParsedDomain[] = [];
  const push = (d: ParsedDomain | null) => {
    if (d && soldSet.has(d.tld) && !out.some(x => x.domain === d.domain) && out.length < max) out.push(d);
  };
  if (parsed) push(parsed);
  for (const tld of suggested) push(parseDomain(`${label}${tld}`));
  const primary = parsed && soldSet.has(parsed.tld) ? parsed : null;
  return { primary, candidates: out };
}
