/**
 * Protección CSRF por origen. Las Server Actions de Next ya comparan `Origin` con `Host`; los Route
 * Handlers que cambian algo (POST/PUT/PATCH/DELETE) llaman a `assertSameOrigin` además de exigir la
 * cookie de sesión `SameSite=Lax`.
 *
 * Regla: la petición debe traer `Origin` (o, si falta, `Referer`) y su origen debe ser el de la web
 * (APP_URL), el del propio host de la petición, o localhost en desarrollo. Sin ninguno de los dos → se
 * rechaza (los navegadores modernos siempre mandan `Origin` en POST).
 */

export interface OriginCheckInput {
  origin: string | null;
  referer: string | null;
  host: string | null;
  forwardedProto?: string | null;
  allowedOrigins: readonly string[];
  allowLocalhost?: boolean;
}

function originOf(value: string | null): string | null {
  if (!value) return null;
  try {
    return new URL(value).origin;
  } catch {
    return null;
  }
}

export function isSameOrigin(input: OriginCheckInput): boolean {
  const candidate = originOf(input.origin) ?? originOf(input.referer);
  if (!candidate || candidate === 'null') return false;
  const allowed = new Set(input.allowedOrigins.map(o => originOf(o)).filter((o): o is string => !!o));
  if (input.host) {
    const proto = (input.forwardedProto ?? 'https').split(',')[0]!.trim();
    allowed.add(`${proto}://${input.host}`);
  }
  if (allowed.has(candidate)) return true;
  if (input.allowLocalhost) {
    const url = new URL(candidate);
    return url.hostname === 'localhost' || url.hostname === '127.0.0.1';
  }
  return false;
}

export class CrossOriginError extends Error {
  constructor() {
    super('origen no permitido');
    this.name = 'CrossOriginError';
  }
}
