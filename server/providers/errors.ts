/**
 * Errores comunes de los proveedores (WHMCS, Plesk, registradores, DNS, pagos).
 *
 * Regla: el `message` puede citar al proveedor tal cual y NUNCA se enseña al cliente. Lo que se enseña es
 * `customerMessage`, en español y sin detalles internos. Ningún error lleva credenciales.
 */

export type ProviderName = 'whmcs' | 'plesk' | 'dondominio' | 'dinahosting' | 'whmcs-registrar' | 'dns' | 'stripe'
  /** Proveedor de infraestructura de VPS y dedicados (área «baremetal», server/providers/infra/). */
  | 'infra';

export type ProviderErrorKind =
  /** El proveedor respondió con un error de negocio (dato no válido, acción no permitida…). */
  | 'api_error'
  /** Falta un permiso de la credencial de API (p. ej. WHMCS «Invalid Permissions»). */
  | 'permission_denied'
  /** Red, DNS, TLS o el reenviador caído. */
  | 'network'
  | 'timeout'
  /** HTTP 5xx. */
  | 'server_error'
  /** HTTP 4xx (credencial o IP no permitida). */
  | 'client_error'
  /** Respuesta que no es JSON o no tiene la forma esperada. */
  | 'invalid_response'
  /** El interruptor de escritura de ese proveedor está apagado: no se ha enviado nada. */
  | 'writes_disabled'
  /** No hay credenciales para ese proveedor (o su cliente real aún no está implementado). */
  | 'not_configured'
  /** La operación no existe para este proveedor (p. ej. DNSSEC en un DNS externo). */
  | 'unsupported'
  /** El recurso no existe o no es del cliente (se trata igual para no revelar nada). */
  | 'not_found';

export interface ProviderErrorOptions {
  provider: ProviderName;
  action: string;
  kind: ProviderErrorKind;
  httpStatus?: number;
  correlationId?: string;
  cause?: unknown;
}

/**
 * Marca común a todas las copias del módulo. Next compila páginas, Server Actions y Route Handlers en capas
 * distintas, cada una con su copia de este fichero, y el registro de proveedores vive en `globalThis`: un
 * error creado en una capa no pasaba `instanceof ProviderError` en la otra (un `writes_disabled` salía como
 * HTTP 500). Con `Symbol.for` + `Symbol.hasInstance`, `instanceof` e `isProviderError` reconocen el error
 * venga de la copia que venga (integración, 2026-12-19).
 */
const PROVIDER_ERROR_BRAND = Symbol.for('cloudin.ProviderError');

export class ProviderError extends Error {
  static [Symbol.hasInstance](value: unknown): boolean {
    return typeof value === 'object' && value !== null && (value as Record<symbol, unknown>)[PROVIDER_ERROR_BRAND] === true;
  }

  readonly [PROVIDER_ERROR_BRAND] = true;
  readonly provider: ProviderName;
  readonly action: string;
  readonly kind: ProviderErrorKind;
  readonly httpStatus?: number;
  readonly correlationId?: string;
  readonly retryable: boolean;

  constructor(message: string, options: ProviderErrorOptions) {
    super(message, { cause: options.cause });
    this.name = 'ProviderError';
    this.provider = options.provider;
    this.action = options.action;
    this.kind = options.kind;
    this.httpStatus = options.httpStatus;
    this.correlationId = options.correlationId;
    this.retryable = isRetryable(options.kind, options.httpStatus);
  }

  /** Texto para el cliente. Nunca incluye el mensaje del proveedor. */
  get customerMessage(): string {
    switch (this.kind) {
      case 'writes_disabled':
        return 'Esta acción todavía no está disponible desde el panel. Si la necesitas ya, abre un ticket y la hacemos nosotros.';
      case 'not_configured':
      case 'permission_denied':
        return 'Esta función todavía no está disponible. Si la necesitas, abre un ticket y te ayudamos.';
      case 'unsupported':
        return 'Esta opción no está disponible para este servicio.';
      case 'not_found':
        return 'No encontramos ese elemento en tu cuenta.';
      case 'api_error':
        return 'No se ha podido completar la operación. Revisa los datos o abre un ticket si el problema sigue.';
      default:
        return 'El servicio no responde en este momento. Inténtalo de nuevo en unos minutos.';
    }
  }

  /** Una línea para los registros: sin credenciales ni datos del cliente. */
  get detail(): string {
    const status = this.httpStatus === undefined ? '' : ` http=${this.httpStatus}`;
    const cid = this.correlationId === undefined ? '' : ` cid=${this.correlationId}`;
    return `${this.provider} ${this.action} ${this.kind}${status}${cid}`;
  }
}

function isRetryable(kind: ProviderErrorKind, httpStatus?: number): boolean {
  if (kind === 'network' || kind === 'timeout' || kind === 'server_error') return true;
  if (kind === 'invalid_response') return httpStatus !== undefined && httpStatus >= 500;
  return false;
}

export function isProviderError(error: unknown): error is ProviderError {
  return error instanceof ProviderError;
}

export function writesDisabled(provider: ProviderName, action: string): ProviderError {
  return new ProviderError(`${provider}: escrituras desactivadas, ${action} no se ha enviado`, {
    provider,
    action,
    kind: 'writes_disabled',
  });
}

export function notConfigured(provider: ProviderName, action: string, why = 'sin credenciales o sin implementar'): ProviderError {
  return new ProviderError(`${provider}: no configurado (${why})`, { provider, action, kind: 'not_configured' });
}

export function unsupported(provider: ProviderName, action: string): ProviderError {
  return new ProviderError(`${provider}: ${action} no está soportado`, { provider, action, kind: 'unsupported' });
}

/** Mensaje seguro para el cliente a partir de cualquier error. */
export function customerMessageOf(error: unknown): string {
  if (isProviderError(error)) return error.customerMessage;
  return 'Ha ocurrido un error inesperado. Inténtalo de nuevo o abre un ticket.';
}
