import { z } from 'zod';
import { ProviderError, type ProviderErrorKind } from '../errors';
import { parseOrThrow, postForm, type FormFields, type FormTransportOptions, type ProxyConfig } from './form-transport';

/**
 * Transporte de la API de dinahosting (https://dinahosting.com/api/documentation), petición «Simple»:
 *  - `POST https://dinahosting.com/special/api.php` con `command=<Comando>`, `responseType=Json` y las
 *    credenciales en `AUTH_USER` / `AUTH_PWD` (la documentación admite también Basic; se mandan en el
 *    cuerpo porque el reenviador de IP fija puede perder cabeceras).
 *  - Respuesta JSON `{ responseCode, message, data, … }`; 1000 = correcto, 1001 = correcto pendiente.
 *  - Arrays con «web format» (valores separados por comas) y estructuras con corchetes estilo PHP
 *    (`contacts[OwnerFirstName]=…`).
 *  - La cuenta tiene restricción de IP: hay que dar de alta la IP del reenviador.
 */

export interface DinahostingConfig {
  apiUrl: string;
  user: string;
  password: string;
  proxy?: ProxyConfig;
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
  onCall?: FormTransportOptions['onCall'];
}

const envelopeSchema = z.object({
  responseCode: z.coerce.number().int(),
  message: z.string().optional(),
  data: z.unknown().optional(),
});

/** Códigos de dinahosting (lista «Types of errors») → tipo de error del panel. */
export function classifyDinahostingError(code: number): ProviderErrorKind {
  if (code === 2303) return 'not_found';
  if (code === 2200 || code === 2201) return 'client_error'; // credencial o IP, o el objeto no es de la cuenta
  if (code === 2307 || code === 2101 || code === 2100) return 'unsupported';
  if (code === 2501) return 'timeout';
  if (code === 2500 || code === 2502 || code === 2503) return 'server_error';
  return 'api_error';
}

export class DinahostingApi {
  constructor(private readonly c: DinahostingConfig) {}

  async call<T extends z.ZodTypeAny>(command: string, fields: FormFields, schema: T): Promise<z.output<T>> {
    const { json, httpStatus } = await postForm(this.c.apiUrl, command, { AUTH_USER: this.c.user, AUTH_PWD: this.c.password, responseType: 'Json', command, ...fields }, {
      provider: 'dinahosting',
      proxy: this.c.proxy,
      timeoutMs: this.c.timeoutMs,
      fetchImpl: this.c.fetchImpl,
      onCall: this.c.onCall,
    });
    const env = parseOrThrow(envelopeSchema, json, 'dinahosting', command);
    if (env.responseCode !== 1000 && env.responseCode !== 1001) {
      throw new ProviderError(`dinahosting responseCode=${env.responseCode}`, { provider: 'dinahosting', action: command, kind: classifyDinahostingError(env.responseCode), httpStatus });
    }
    return parseOrThrow(schema, env.data ?? null, 'dinahosting', command);
  }
}

/** Una estructura como parámetros PHP: `{ OwnerFirstName: 'x' }` → `contacts[OwnerFirstName]=x`. */
export function structFields(name: string, values: Record<string, string | null | undefined>): FormFields {
  const out: FormFields = {};
  for (const [k, v] of Object.entries(values)) if (v !== undefined && v !== null) out[`${name}[${k}]`] = v;
  return out;
}

export const dhBool = z.union([z.boolean(), z.number(), z.string()]).transform(v => v === true || v === 1 || v === '1' || v === 'true');
export const dhString = z.union([z.string(), z.number()]).transform(v => String(v));
export const dhAny = z.unknown();
