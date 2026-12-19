import { z } from 'zod';
import { ProviderError, type ProviderName } from '../errors';

/**
 * Transporte HTTP común de los registradores (DonDominio, dinahosting): POST
 * `application/x-www-form-urlencoded`, respuesta JSON, tiempo límite y errores tipados.
 *
 * Reenviador de IP fija: los dos registradores solo aceptan IPs en lista blanca y Vercel no tiene IP de
 * salida fija. Con `proxy` se envía el MISMO cuerpo al reenviador, con la URL real en `X-Target-Url` y su
 * token en la cabecera `X-Ola-Token` y en el campo `ola_proxy_token` del cuerpo (mismo protocolo que el de
 * WHMCS, ver server/providers/billing/http.ts). OJO: el reenviador de OLA que usa WHMCS tiene el destino
 * fijado (solo WHMCS); para los registradores hace falta otra instancia o ampliar su lista de destinos
 * (docs/panel/decisions.md, 2026-12-19 · Dominios).
 *
 * Nunca se registran el cuerpo, las credenciales ni la respuesta: solo acción, estado y tiempo.
 */

export const PROXY_TOKEN_FIELD = 'ola_proxy_token';

export interface ProxyConfig {
  url: string;
  token: string;
}

export type FormFields = Record<string, string | number | boolean | null | undefined>;

export interface FormTransportOptions {
  provider: ProviderName;
  /** Tiempo límite por petición (ms). */
  timeoutMs?: number;
  proxy?: ProxyConfig;
  fetchImpl?: typeof fetch;
  /** Para los logs (sin datos del cliente). */
  onCall?: (info: { action: string; status: number | null; ms: number; ok: boolean }) => void;
}

export function encodeForm(fields: FormFields): URLSearchParams {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(fields)) {
    if (value === undefined || value === null) continue;
    params.set(key, typeof value === 'boolean' ? (value ? 'true' : 'false') : String(value));
  }
  return params;
}

/** POST de formulario → JSON (sin validar: lo valida quien llama con su zod). */
export async function postForm(url: string, action: string, fields: FormFields, o: FormTransportOptions): Promise<{ json: unknown; httpStatus: number }> {
  const params = encodeForm(fields);
  const headers: Record<string, string> = {
    'content-type': 'application/x-www-form-urlencoded; charset=utf-8',
    accept: 'application/json',
  };
  let target = url;
  if (o.proxy) {
    target = o.proxy.url;
    headers['x-target-url'] = url;
    headers['x-ola-token'] = o.proxy.token;
    params.set(PROXY_TOKEN_FIELD, o.proxy.token);
  }
  const timeoutMs = o.timeoutMs ?? 20_000;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const started = Date.now();
  let response: Response;
  try {
    response = await (o.fetchImpl ?? fetch)(target, { method: 'POST', headers, body: params.toString(), signal: controller.signal, cache: 'no-store' });
  } catch (error) {
    const aborted = controller.signal.aborted;
    o.onCall?.({ action, status: null, ms: Date.now() - started, ok: false });
    throw new ProviderError(aborted ? `sin respuesta en ${timeoutMs} ms` : 'error de red', { provider: o.provider, action, kind: aborted ? 'timeout' : 'network', cause: error });
  } finally {
    clearTimeout(timer);
  }
  const httpStatus = response.status;
  const raw = await response.text().catch(() => '');
  o.onCall?.({ action, status: httpStatus, ms: Date.now() - started, ok: httpStatus < 400 });
  if (httpStatus >= 500) throw new ProviderError(`HTTP ${httpStatus}`, { provider: o.provider, action, kind: 'server_error', httpStatus });
  if (httpStatus >= 400) throw new ProviderError(`HTTP ${httpStatus}`, { provider: o.provider, action, kind: 'client_error', httpStatus });
  try {
    return { json: JSON.parse(raw) as unknown, httpStatus };
  } catch (error) {
    throw new ProviderError('la respuesta no es JSON', { provider: o.provider, action, kind: 'invalid_response', httpStatus, cause: error });
  }
}

/** Valida con zod y convierte el fallo en `invalid_response` (citando solo las rutas, nunca valores). */
export function parseOrThrow<T extends z.ZodTypeAny>(schema: T, value: unknown, provider: ProviderName, action: string): z.output<T> {
  const r = schema.safeParse(value);
  if (!r.success) {
    throw new ProviderError(`forma inesperada: ${r.error.issues.slice(0, 3).map(i => i.path.join('.')).join(', ')}`, { provider, action, kind: 'invalid_response' });
  }
  return r.data as z.output<T>;
}

/**
 * Configuración del reenviador para los registradores, leída de REGISTRAR_PROXY_URL y
 * REGISTRAR_PROXY_TOKEN (opcionales; sin ellas se llama directo, que vale en local con la IP en la lista
 * blanca del registrador). No se reutiliza WHMCS_PROXY_URL porque ese reenviador solo admite WHMCS.
 */
const proxyEnv = z.object({
  REGISTRAR_PROXY_URL: z.string().url().optional(),
  REGISTRAR_PROXY_TOKEN: z.string().min(16).optional(),
});

export function registrarProxyFromEnv(source: Record<string, string | undefined> = process.env): ProxyConfig | undefined {
  const clean = Object.fromEntries(Object.entries(source).filter(([k, v]) => k.startsWith('REGISTRAR_PROXY_') && v !== undefined && v.trim() !== ''));
  const r = proxyEnv.safeParse(clean);
  if (!r.success || !r.data.REGISTRAR_PROXY_URL || !r.data.REGISTRAR_PROXY_TOKEN) return undefined;
  return { url: r.data.REGISTRAR_PROXY_URL, token: r.data.REGISTRAR_PROXY_TOKEN };
}

/**
 * Interruptor de llamadas REALES a los registradores (lectura incluida): REGISTRAR_API_LIVE=true.
 * Hay credenciales de dinahosting en el entorno que nunca se han probado y DonDominio bloquea cuentas
 * tras errores repetidos: hasta que el propietario lo active, los clientes reales no llaman a nada y la
 * ficha cae a «registrador no conectado» (solo lectura + ticket). Decisión 2026-12-19 · Dominios.
 */
export function registrarApiLive(source: Record<string, string | undefined> = process.env): boolean {
  const v = source.REGISTRAR_API_LIVE;
  return v === 'true' || v === '1';
}
