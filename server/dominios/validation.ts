import { isIPv4, isIPv6 } from 'node:net';
import { domainToASCII } from 'node:url';
import { z } from 'zod';
import { isValidSpanishPostcode, isValidSpanishTaxId, toWhmcsPhone } from '../validation/es';

/**
 * Validación (zod) de todo lo que entra en el área «dominios». Mensajes en español. Lo que no pasa por
 * aquí no llega a ningún proveedor.
 */

const LABEL = /^(?!-)[a-z0-9-]{1,63}(?<!-)$/;
const HOST_LABEL = /^(\*|_?[a-z0-9](?:[a-z0-9_-]{0,61}[a-z0-9])?|_[a-z0-9])$/;

/** `Mi-Dominio.ES` / `https://www.midominio.es/x` / `españa.com` → `midominio.es` / `xn--espaa-rta.com`. Null si no vale. */
export function normaliseDomainName(raw: string, options: { keepWww?: boolean } = {}): string | null {
  let s = raw.trim().toLowerCase();
  s = s.replace(/^[a-z]+:\/\//, '').replace(/[/?#].*$/, '').replace(/\.$/, '');
  if (!options.keepWww) s = s.replace(/^www\./, '');
  if (s === '' || s.length > 253) return null;
  const ascii = domainToASCII(s);
  if (!ascii) return null;
  const labels = ascii.split('.');
  if (labels.length < 2 || !labels.every(l => LABEL.test(l))) return null;
  if (!/^(xn--)?[a-z]{2,63}$|^xn--[a-z0-9-]+$/.test(labels[labels.length - 1]!)) return null;
  return ascii;
}

export function isHostname(value: string): boolean {
  return normaliseDomainName(value, { keepWww: true }) !== null;
}

export const domainNameSchema = z.string().max(300).transform((v, ctx) => {
  const d = normaliseDomainName(v);
  if (!d) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'Escribe un dominio válido, por ejemplo midominio.es.' });
    return z.NEVER;
  }
  return d;
});

/** Nombre dentro de la zona: `@`, `www`, `_dmarc`, `*.tienda`, `_sip._tls`… */
export const recordHostSchema = z
  .string()
  .trim()
  .toLowerCase()
  .max(200)
  .transform(v => (v === '' ? '@' : v.replace(/\.$/, '')))
  .refine(v => v === '@' || v.split('.').every(l => HOST_LABEL.test(l)), 'Nombre no válido: usa @ para el dominio o un subdominio como www.')
  .refine(v => !v.split('.').slice(1).includes('*'), 'El comodín * solo puede ir al principio.');

export const ttlSchema = z.coerce.number().int('El TTL es un número entero.').min(60, 'El TTL mínimo es 60 segundos.').max(86_400, 'El TTL máximo es 86400 segundos (un día).').default(3600);

const priority = z.coerce.number().int().min(0, 'La prioridad va de 0 a 65535.').max(65_535, 'La prioridad va de 0 a 65535.');
const target = z.string().trim().toLowerCase().max(253).transform(v => v.replace(/\.$/, '')).refine(isHostname, 'Escribe un nombre de servidor válido, por ejemplo mail.midominio.es.');

/** Tipos que el cliente puede crear (los NS del dominio se cambian en «Servidores DNS»). */
export const EDITABLE_RECORD_TYPES = ['A', 'AAAA', 'CNAME', 'MX', 'TXT', 'SRV', 'CAA'] as const;
export type EditableRecordType = (typeof EDITABLE_RECORD_TYPES)[number];

const base = { host: recordHostSchema, ttl: ttlSchema };

export const dnsRecordInputSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('A'), ...base, value: z.string().trim().refine(v => isIPv4(v), 'Escribe una IPv4 válida, por ejemplo 192.0.2.10.') }),
  z.object({ type: z.literal('AAAA'), ...base, value: z.string().trim().toLowerCase().refine(v => isIPv6(v), 'Escribe una IPv6 válida.') }),
  z.object({ type: z.literal('CNAME'), ...base, value: target }),
  z.object({ type: z.literal('MX'), ...base, value: target, priority }),
  z.object({
    type: z.literal('TXT'),
    ...base,
    value: z
      .string()
      .trim()
      .transform(v => (v.length >= 2 && v.startsWith('"') && v.endsWith('"') ? v.slice(1, -1) : v))
      .refine(v => v.length >= 1 && v.length <= 2048, 'El texto va de 1 a 2048 caracteres.')
      .refine(v => !/[\u0000-\u001f\u007f]/.test(v), 'El texto no puede tener saltos de línea ni caracteres de control.'),
  }),
  z.object({
    type: z.literal('SRV'),
    ...base,
    priority,
    weight: z.coerce.number().int().min(0).max(65_535),
    port: z.coerce.number().int().min(1, 'Puerto de 1 a 65535.').max(65_535, 'Puerto de 1 a 65535.'),
    value: target,
  }),
  z.object({
    type: z.literal('CAA'),
    ...base,
    flag: z.coerce.number().int().min(0).max(255).default(0),
    tag: z.enum(['issue', 'issuewild', 'iodef'], { message: 'Etiqueta CAA: issue, issuewild o iodef.' }),
    value: z.string().trim().min(1).max(255).refine(v => !/["\u0000-\u001f]/.test(v), 'Sin comillas ni caracteres de control.'),
  }),
]).superRefine((r, ctx) => {
  if (r.type === 'CNAME' && r.host === '@') ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['host'], message: 'El dominio principal (@) no puede ser un CNAME: usa un registro A.' });
  if (r.type === 'SRV' && !/^_[a-z0-9-]+\._(tcp|udp|tls)(\.|$)/.test(r.host)) ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['host'], message: 'Un SRV se llama _servicio._protocolo, por ejemplo _sip._tls.' });
});

export type DnsRecordInput = z.infer<typeof dnsRecordInputSchema>;

/** Entrada validada → registro del proveedor (SRV: valor «peso puerto destino»; CAA: «flag tag "valor"»). */
export function toNewDnsRecord(r: DnsRecordInput): { type: EditableRecordType; host: string; value: string; ttl: number; priority?: number | null } {
  switch (r.type) {
    case 'MX':
      return { type: 'MX', host: r.host, value: r.value, ttl: r.ttl, priority: r.priority };
    case 'SRV':
      return { type: 'SRV', host: r.host, value: `${r.weight} ${r.port} ${r.value}`, ttl: r.ttl, priority: r.priority };
    case 'CAA':
      return { type: 'CAA', host: r.host, value: `${r.flag} ${r.tag} "${r.value}"`, ttl: r.ttl, priority: null };
    default:
      return { type: r.type, host: r.host, value: r.value, ttl: r.ttl, priority: null };
  }
}

export const nameserversSchema = z
  .array(z.string().trim().toLowerCase().max(253))
  .transform(list => list.map(n => n.replace(/\.$/, '')).filter(n => n !== ''))
  .refine(list => list.length >= 2, 'Pon al menos dos servidores DNS.')
  .refine(list => list.length <= 7, 'Como mucho siete servidores DNS.')
  .refine(list => list.every(isHostname), 'Algún servidor DNS no es un nombre válido (por ejemplo ns1.cloudinhosting.com).')
  .refine(list => new Set(list).size === list.length, 'Hay servidores DNS repetidos.');

export const CLOUDIN_NAMESERVERS = ['ns1.cloudinhosting.com', 'ns2.cloudinhosting.com'] as const;

export const dsRecordSchema = z.object({
  keyTag: z.coerce.number().int().min(0).max(65_535),
  algorithm: z.coerce.number().int().refine(v => [5, 7, 8, 10, 13, 14, 15, 16].includes(v), 'Algoritmo no admitido.'),
  digestType: z.coerce.number().int().refine(v => [1, 2, 4].includes(v), 'Tipo de digest: 1 (SHA-1), 2 (SHA-256) o 4 (SHA-384).'),
  digest: z.string().trim().toUpperCase().regex(/^[0-9A-F]+$/, 'El digest es hexadecimal.'),
}).refine(d => d.digest.length === { 1: 40, 2: 64, 4: 96 }[d.digestType as 1 | 2 | 4], { path: ['digest'], message: 'La longitud del digest no corresponde a su tipo.' });

export const glueRecordSchema = z.object({
  host: z.string().trim().toLowerCase().max(253),
  ipv4: z.string().trim().refine(v => isIPv4(v), 'IPv4 no válida.'),
  ipv6: z.string().trim().optional().transform(v => (v ? v : undefined)).refine(v => v === undefined || isIPv6(v), 'IPv6 no válida.'),
});

export const webRedirectSchema = z.object({
  source: recordHostSchema,
  target: z.string().trim().max(2048).url('Escribe la dirección completa, con https://.').refine(v => /^https?:\/\//i.test(v), 'Solo direcciones http o https.'),
  type: z.enum(['301', '302', 'frame']).transform(v => (v === 'frame' ? ('frame' as const) : (Number(v) as 301 | 302))),
});

export const mailForwardSchema = z.object({
  from: z.string().trim().toLowerCase().max(64).regex(/^(\*|[a-z0-9._%+-]{1,64})$/, 'Escribe la parte de antes de la @ (o * para todo).'),
  to: z
    .string()
    .max(1000)
    .transform(v => v.split(/[\s,;]+/).map(x => x.trim().toLowerCase()).filter(Boolean))
    .pipe(z.array(z.string().email('Algún destino no es un email válido.')).min(1, 'Pon al menos un destino.').max(5, 'Como mucho cinco destinos.')),
});

const COUNTRY = /^[A-Z]{2}$/;

export const contactSchema = z
  .object({
    type: z.enum(['individual', 'organization']),
    firstName: z.string().trim().min(1, 'Falta el nombre.').max(80),
    lastName: z.string().trim().min(1, 'Faltan los apellidos.').max(120),
    organization: z.string().trim().max(150).optional().transform(v => (v ? v : null)),
    identNumber: z.string().trim().toUpperCase().max(30).optional().transform(v => (v ? v.replace(/[\s-]/g, '') : null)),
    email: z.string().trim().toLowerCase().email('Email no válido.').max(150),
    phone: z.string().trim().max(30),
    address: z.string().trim().min(3, 'Falta la dirección.').max(200),
    city: z.string().trim().min(1, 'Falta la localidad.').max(100),
    state: z.string().trim().min(1, 'Falta la provincia.').max(100),
    postcode: z.string().trim().min(3, 'Falta el código postal.').max(12),
    country: z.string().trim().toUpperCase().regex(COUNTRY, 'País con dos letras (ES, PT, FR…).'),
  })
  .transform((c, ctx) => {
    const phone = toWhmcsPhone(c.phone);
    if (!phone) ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['phone'], message: 'Teléfono no válido (por ejemplo +34 600 000 000).' });
    if (c.type === 'organization' && !c.organization) ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['organization'], message: 'Falta el nombre de la empresa.' });
    if (c.country === 'ES') {
      if (!c.identNumber || !isValidSpanishTaxId(c.identNumber)) ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['identNumber'], message: 'NIF, NIE o CIF no válido.' });
      if (!isValidSpanishPostcode(c.postcode)) ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['postcode'], message: 'Código postal no válido.' });
    }
    return { ...c, phone: phone ?? c.phone };
  });

export const contactRoleSchema = z.enum(['owner', 'admin', 'tech', 'billing']);

export const yearsSchema = z.coerce.number().int().min(1, 'De 1 a 10 años.').max(10, 'De 1 a 10 años.');

/** Mensajes de zod → { campo: mensaje } (primer error de cada campo) y un resumen. */
export function fieldErrors(error: z.ZodError): { summary: string; fields: Record<string, string> } {
  const fields: Record<string, string> = {};
  for (const issue of error.issues) {
    const key = issue.path.join('.') || '_';
    if (!(key in fields)) fields[key] = issue.message;
  }
  return { summary: error.issues[0]?.message ?? 'Revisa los datos.', fields };
}
