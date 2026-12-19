import { z, type ZodType, type ZodTypeDef } from 'zod';
import { ProviderError, type ProviderErrorKind } from '../errors';
import { buildPleskCliCall, type PleskServer } from './plesk-config';
import { parseXml, textAt, XmlParseError, type XmlNode } from './plesk-xml';

/**
 * Transporte HTTP de un servidor Plesk (Obsidian 18): las tres vías de su API, con la clave del servidor.
 *
 *  - REST  `https://<host>:8443/api/v2/…`, cabecera `X-API-Key` (docs: «Plesk REST API», /api/v2).
 *  - XML   `POST https://<host>:8443/enterprise/control/agent.php`, cabecera `KEY` (la misma clave
 *          secreta; docs: «XML API › Authentication via secret key»).
 *  - CLI   `POST /api/v2/cli/<utilidad>/call` con `{ "params": [...] }`: SOLO lo que acepta
 *          `buildPleskCliCall` (lista blanca y parámetros como array; Plesk no los pasa por un shell).
 *
 * Registros: servidor (id), vía, plantilla de ruta u operador, estado y duración. NUNCA la clave, los
 * dominios, los buzones ni el cuerpo (puede llevar contraseñas).
 */

export interface PleskLogger {
  info(fields: Record<string, unknown>): void;
  warn(fields: Record<string, unknown>): void;
}

export interface PleskTransportOptions {
  server: PleskServer;
  fetchImpl?: typeof fetch;
  /** Por defecto 20 s (lecturas y escrituras normales). La CLI de copias pide más. */
  timeoutMs?: number;
  logger?: PleskLogger;
}

export interface CliResult {
  code: number;
  stdout: string;
  stderr: string;
}

const cliResultSchema = z.object({ code: z.coerce.number(), stdout: z.string().default(''), stderr: z.string().default('') });

/** Códigos de error de la API XML (docs: «XML API › Error codes») → tipo de error del panel. */
export function xmlErrorKind(errcode: number): ProviderErrorKind {
  if (errcode === 1001 || errcode === 1002) return 'client_error'; // autenticación / versión
  if (errcode === 1006) return 'permission_denied';
  if (errcode === 1013 || errcode === 1015) return 'not_found'; // el objeto no existe
  if (errcode === 1023 || errcode === 1024) return 'unsupported';
  return 'api_error';
}

function httpKind(status: number): ProviderErrorKind {
  if (status === 404) return 'not_found';
  if (status === 401 || status === 403) return 'client_error';
  if (status >= 500) return 'server_error';
  return 'api_error';
}

export class PleskTransport {
  readonly server: PleskServer;
  private readonly fetchImpl: typeof fetch;
  private readonly timeoutMs: number;
  private readonly logger?: PleskLogger;

  constructor(options: PleskTransportOptions) {
    this.server = options.server;
    this.fetchImpl = options.fetchImpl ?? fetch;
    this.timeoutMs = options.timeoutMs ?? 20_000;
    this.logger = options.logger;
  }

  private base(): string {
    return `https://${this.server.host}:${this.server.port}`;
  }

  /**
   * Llamada REST. `path` es una plantilla con `:param` (p. ej. `/databases/:id`); los valores van en
   * `params` y se codifican. Así el registro solo ve la plantilla.
   */
  async rest<T>(method: 'GET' | 'POST' | 'PUT' | 'DELETE', path: string, opts: { action: string; schema: ZodType<T, ZodTypeDef, unknown>; params?: Record<string, string | number>; query?: Record<string, string | number | undefined>; body?: unknown; timeoutMs?: number }): Promise<T> {
    const filled = path.replace(/:([a-z]+)/gi, (_, k: string) => {
      const v = opts.params?.[k];
      if (v === undefined) throw new Error(`falta el parámetro ${k}`);
      return encodeURIComponent(String(v));
    });
    const url = new URL(`${this.base()}/api/v2${filled}`);
    for (const [k, v] of Object.entries(opts.query ?? {})) if (v !== undefined) url.searchParams.set(k, String(v));
    const attempts = method === 'GET' ? 2 : 1;
    let lastError: ProviderError | null = null;
    for (let attempt = 1; attempt <= attempts; attempt++) {
      try {
        const res = await this.send(url.toString(), {
          method,
          headers: { 'X-API-Key': this.server.apiKey, Accept: 'application/json', ...(opts.body === undefined ? {} : { 'Content-Type': 'application/json' }) },
          body: opts.body === undefined ? undefined : JSON.stringify(opts.body),
        }, { via: 'rest', what: `${method} ${path}`, action: opts.action, timeoutMs: opts.timeoutMs });
        const text = await res.text();
        if (!res.ok) throw new ProviderError(`plesk rest http ${res.status}`, { provider: 'plesk', action: opts.action, kind: httpKind(res.status), httpStatus: res.status });
        let json: unknown = null;
        if (text.trim() !== '') {
          try {
            json = JSON.parse(text);
          } catch {
            throw new ProviderError('plesk rest: respuesta no JSON', { provider: 'plesk', action: opts.action, kind: 'invalid_response', httpStatus: res.status });
          }
        }
        const parsed = opts.schema.safeParse(json);
        if (!parsed.success) throw new ProviderError('plesk rest: respuesta con otra forma', { provider: 'plesk', action: opts.action, kind: 'invalid_response', httpStatus: res.status });
        return parsed.data;
      } catch (error) {
        const e = error instanceof ProviderError ? error : new ProviderError('plesk rest: fallo', { provider: 'plesk', action: opts.action, kind: 'network', cause: error });
        lastError = e;
        if (!e.retryable || attempt === attempts) throw e;
      }
    }
    throw lastError ?? new ProviderError('plesk rest: fallo', { provider: 'plesk', action: opts.action, kind: 'network' });
  }

  /**
   * Paquete XML (construido con `packet()`): devuelve el `<packet>` de la respuesta. Lanza si Plesk
   * responde con un error de sistema; los errores de cada operación los comprueba `xmlOk`.
   */
  async xml(body: string, opts: { action: string; operator: string; timeoutMs?: number }): Promise<XmlNode> {
    const res = await this.send(`${this.base()}/enterprise/control/agent.php`, {
      method: 'POST',
      headers: { KEY: this.server.apiKey, 'Content-Type': 'text/xml; charset=UTF-8', HTTP_PRETTY_PRINT: 'TRUE' },
      body,
    }, { via: 'xml', what: opts.operator, action: opts.action, timeoutMs: opts.timeoutMs });
    const text = await res.text();
    if (!res.ok) throw new ProviderError(`plesk xml http ${res.status}`, { provider: 'plesk', action: opts.action, kind: httpKind(res.status), httpStatus: res.status });
    let root: XmlNode;
    try {
      root = parseXml(text);
    } catch (error) {
      throw new ProviderError('plesk xml: respuesta no válida', { provider: 'plesk', action: opts.action, kind: 'invalid_response', cause: error instanceof XmlParseError ? error : undefined });
    }
    if (root.name !== 'packet') throw new ProviderError('plesk xml: sin <packet>', { provider: 'plesk', action: opts.action, kind: 'invalid_response' });
    const system = root.children.find(c => c.name === 'system');
    if (system && textAt(system, 'status') === 'error') {
      const code = Number(textAt(system, 'errcode') ?? 0);
      throw new ProviderError(`plesk xml: error de sistema ${code}`, { provider: 'plesk', action: opts.action, kind: xmlErrorKind(code) });
    }
    return root;
  }

  /** Utilidad de la CLI por REST, siempre validada con la lista blanca. Lanza si el código de salida no es 0. */
  async cli(utility: string, params: readonly string[], opts: { action: string; timeoutMs?: number; allowExitCodes?: number[] }): Promise<CliResult> {
    const call = buildPleskCliCall(utility, params);
    const result = await this.rest('POST', '/cli/:utility/call', { action: opts.action, schema: cliResultSchema, params: { utility: call.utility }, body: call.body, timeoutMs: opts.timeoutMs });
    if (result.code !== 0 && !(opts.allowExitCodes ?? []).includes(result.code)) {
      throw new ProviderError(`plesk cli: código de salida ${result.code}`, { provider: 'plesk', action: opts.action, kind: 'api_error' });
    }
    return result;
  }

  private async send(url: string, init: RequestInit, meta: { via: string; what: string; action: string; timeoutMs?: number }): Promise<Response> {
    const started = Date.now();
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), meta.timeoutMs ?? this.timeoutMs);
    try {
      const res = await this.fetchImpl(url, { ...init, signal: controller.signal, cache: 'no-store' });
      this.logger?.info({ server: this.server.id, via: meta.via, call: meta.what, action: meta.action, status: res.status, ms: Date.now() - started });
      return res;
    } catch (error) {
      const timedOut = controller.signal.aborted;
      this.logger?.warn({ server: this.server.id, via: meta.via, call: meta.what, action: meta.action, error: timedOut ? 'timeout' : 'network', ms: Date.now() - started });
      throw new ProviderError(timedOut ? 'plesk: tiempo agotado' : 'plesk: error de red', { provider: 'plesk', action: meta.action, kind: timedOut ? 'timeout' : 'network', cause: error });
    } finally {
      clearTimeout(timer);
    }
  }
}

/**
 * Comprueba los `<result>` de una operación XML (`operator/op/result`). Devuelve los resultados si todos
 * están en `ok`; si alguno es `error`, lanza con su código.
 */
export function xmlOk(root: XmlNode, operator: string, op: string, action: string): XmlNode[] {
  const opNode = root.children.find(c => c.name === operator)?.children.find(c => c.name === op);
  if (!opNode) throw new ProviderError('plesk xml: falta la operación en la respuesta', { provider: 'plesk', action, kind: 'invalid_response' });
  const results = opNode.children.filter(c => c.name === 'result');
  for (const r of results) {
    if (textAt(r, 'status') === 'error') {
      const code = Number(textAt(r, 'errcode') ?? 0);
      throw new ProviderError(`plesk xml: error ${code} en ${operator}.${op}`, { provider: 'plesk', action, kind: xmlErrorKind(code) });
    }
  }
  return results;
}
