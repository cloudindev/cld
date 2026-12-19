import { z } from 'zod';
import { ProviderError, type ProviderErrorKind } from '../errors';
import { parseOrThrow, postForm, type FormFields, type FormTransportOptions, type ProxyConfig } from './form-transport';

/**
 * Transporte de la API Simple-POST de DonDominio (https://dondominio.dev/es/api/docs/api/, v1.0.27):
 *  - `POST https://simple-api.dondominio.net/<módulo>/<acción>/`, cuerpo de formulario con `apiuser` y
 *    `apipasswd` en cada llamada; la IP de salida tiene que estar en su lista blanca.
 *  - Respuesta `{ success, errorCode, errorCodeMsg, action, version, messages?, responseData }`.
 *  - `errorCode` → tipo de error del panel (tabla 10.1.1 de la documentación).
 *
 * Lo usan el registrador (`dondominio.ts`) y la zona DNS (`../dns/dondominio-dns.ts`).
 */

export interface DonDominioConfig {
  apiUrl: string;
  user: string;
  password: string;
  proxy?: ProxyConfig;
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
  onCall?: FormTransportOptions['onCall'];
}

const envelopeSchema = z.object({
  success: z.boolean(),
  errorCode: z.coerce.number().int(),
  errorCodeMsg: z.string().optional().default(''),
  action: z.string().optional(),
  version: z.string().optional(),
  messages: z.array(z.string()).optional(),
  // `responseData` puede llegar como `[]` cuando no hay datos.
  responseData: z.unknown().optional(),
});

/** Códigos de error de DonDominio → tipo de error del panel. */
export function classifyDonDominioError(code: number): ProviderErrorKind {
  if (code === 2008 || code === 3001 || code === 4001 || code === 4002 || code === 5001) return 'not_found';
  // Sesión, credenciales, cuenta bloqueada o filtrada (IP fuera de la lista blanca).
  if (code === 200 || code === 201 || code === 210 || (code >= 1000 && code <= 1030)) return 'client_error';
  if (code === 103 || code === 300) return 'permission_denied';
  if (code === 104) return 'unsupported';
  if (code === 2003) return 'server_error'; // TLD en mantenimiento
  return 'api_error';
}

export class DonDominioApi {
  constructor(private readonly c: DonDominioConfig) {}

  /**
   * Llama a `path` (p. ej. `domain/getinfo`) y devuelve `responseData` validado con `schema`.
   * Lanza `ProviderError` con el tipo según `errorCode`; el `message` lleva solo el código.
   */
  async call<T extends z.ZodTypeAny>(path: string, fields: FormFields, schema: T): Promise<z.output<T>> {
    const action = path.replace(/^\/+|\/+$/g, '');
    const url = `${this.c.apiUrl.replace(/\/+$/, '')}/${action}/`;
    const { json, httpStatus } = await postForm(url, action, { apiuser: this.c.user, apipasswd: this.c.password, 'output-format': 'json', ...fields }, {
      provider: 'dondominio',
      proxy: this.c.proxy,
      timeoutMs: this.c.timeoutMs,
      fetchImpl: this.c.fetchImpl,
      onCall: this.c.onCall,
    });
    const env = parseOrThrow(envelopeSchema, json, 'dondominio', action);
    if (!env.success || env.errorCode !== 0) {
      throw new ProviderError(`DonDominio errorCode=${env.errorCode}`, { provider: 'dondominio', action, kind: classifyDonDominioError(env.errorCode), httpStatus });
    }
    const data = Array.isArray(env.responseData) && env.responseData.length === 0 ? {} : (env.responseData ?? {});
    return parseOrThrow(schema, data, 'dondominio', action);
  }
}

// ─── esquemas de respuesta (solo lo que se usa; zod descarta el resto) ───────

const bool = z.union([z.boolean(), z.literal(1), z.literal(0), z.literal('1'), z.literal('0'), z.literal('true'), z.literal('false')]).transform(v => v === true || v === 1 || v === '1' || v === 'true');
const num = z.union([z.number(), z.string()]).transform(v => Number(v));

export const ddDomainBase = z.object({
  name: z.string(),
  status: z.string().optional().default(''),
  tld: z.string().optional(),
  tsExpir: z.string().optional().nullable(),
  domainID: num.optional(),
});

export const ddStatusSchema = ddDomainBase.extend({
  tsCreate: z.string().optional().nullable(),
  renewable: bool.optional(),
  renewalMode: z.string().optional(),
  modifyBlock: bool.optional(),
  transferBlock: bool.optional(),
  whoisPrivacy: bool.optional(),
  authcodeCheck: bool.optional(),
  serviceAssociated: bool.optional(),
  ownerverification: z.string().optional(),
  transferStatus: z.string().optional(),
});

export const ddCheckSchema = z.object({
  domains: z.array(z.object({ name: z.string(), punycode: z.string().optional(), tld: z.string().optional(), available: bool, premium: bool.optional().default(false), price: num.optional().nullable(), currency: z.string().optional() })),
});

export const ddCheckTransferSchema = z.object({
  domains: z.array(z.object({ name: z.string(), punycode: z.string().optional(), transferavail: bool, transfermsg: z.union([z.array(z.string()), z.string()]).optional(), price: num.optional().nullable() })),
});

export const ddOperationSchema = z.object({
  billing: z.object({ total: num.optional(), currency: z.string().optional() }).optional(),
  domains: z.array(ddDomainBase.extend({ period: num.optional(), renewPeriod: num.optional() })).optional().default([]),
});

export const ddNameserversSchema = ddDomainBase.extend({
  defaultNS: bool.optional(),
  nameservers: z.array(z.object({ order: num.optional(), name: z.string(), ipv4: z.string().optional().nullable() })).optional().default([]),
});

export const ddAuthcodeSchema = ddDomainBase.extend({ authcode: z.string() });

export const ddContactSchema = z.object({
  contactID: z.string().optional(),
  contactType: z.string().optional(),
  firstName: z.string().optional().default(''),
  lastName: z.string().optional().default(''),
  orgName: z.string().optional().nullable(),
  identNumber: z.string().optional().nullable(),
  email: z.string().optional().default(''),
  phone: z.string().optional().default(''),
  address: z.string().optional().default(''),
  postalCode: z.string().optional().default(''),
  city: z.string().optional().default(''),
  state: z.string().optional().default(''),
  country: z.string().optional().default(''),
});

export const ddContactsSchema = ddDomainBase.extend({
  contactOwner: ddContactSchema.optional(),
  contactAdmin: ddContactSchema.optional(),
  contactTech: ddContactSchema.optional(),
  contactBilling: ddContactSchema.optional(),
});

export const ddGlueSchema = ddDomainBase.extend({
  gluerecords: z.array(z.object({ name: z.string(), ipv4: z.string().optional().nullable(), ipv6: z.string().optional().nullable() })).optional().default([]),
});

export const ddDnssecSchema = z.object({
  dnssec: z
    .union([
      z.object({ active: bool.optional(), entries: z.array(z.object({ keytag: num, algorithm: num, digesttype: num, digest: z.string() })).optional().default([]) }),
      // `domain/getdnssec` puede devolver directamente la lista.
      z.array(z.object({ keytag: num, algorithm: num, digesttype: num, digest: z.string() })),
    ])
    .optional(),
});

export const ddDnsListSchema = z.object({
  queryInfo: z.object({ total: num.optional() }).optional(),
  dns: z.array(z.object({ entityID: z.string(), name: z.string(), type: z.string(), ttl: z.union([z.string(), z.number()]).optional(), priority: z.union([z.string(), z.number()]).optional(), value: z.string() })).optional().default([]),
});

export const ddRedirectListSchema = z.object({
  redirect: z.array(z.object({ entityID: z.string(), origin: z.string(), destination: z.string(), type: z.union([z.string(), z.number()]) })).optional().default([]),
});

export const ddParkingSchema = z.object({ parking: z.object({ enabled: bool }).optional() });

export const ddEmpty = z.unknown();
