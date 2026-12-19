import 'server-only';
import { headers } from 'next/headers';
import { env } from '../env';
import { CrossOriginError, isSameOrigin } from './origin';

export interface RequestMeta {
  ip: string | null;
  userAgent: string | null;
}

/** IP y navegador del cliente para la auditoría y las sesiones (Vercel pone la IP real en x-forwarded-for). */
export async function requestMeta(): Promise<RequestMeta> {
  const h = await headers();
  const forwarded = h.get('x-forwarded-for');
  const ip = forwarded?.split(',')[0]?.trim() || h.get('x-real-ip')?.trim() || null;
  const ua = h.get('user-agent');
  return { ip: ip && ip.length <= 45 ? ip : null, userAgent: ua ? ua.slice(0, 300) : null };
}

/** Lanza `CrossOriginError` si la petición no viene de la propia web. Para Route Handlers que escriben. */
export async function assertSameOrigin(): Promise<void> {
  const h = await headers();
  const ok = isSameOrigin({
    origin: h.get('origin'),
    referer: h.get('referer'),
    host: h.get('x-forwarded-host') ?? h.get('host'),
    forwardedProto: h.get('x-forwarded-proto') ?? (env().NODE_ENV === 'production' ? 'https' : 'http'),
    allowedOrigins: [env().APP_URL],
    allowLocalhost: env().NODE_ENV !== 'production',
  });
  if (!ok) throw new CrossOriginError();
}
