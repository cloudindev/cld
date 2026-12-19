import 'server-only';
import { cookies } from 'next/headers';
import { env } from '../env';

/**
 * Última búsqueda de dominios. Los formularios de la web la envían por POST a /comprar/buscar/ y se guarda
 * en una cookie corta, para que el nombre buscado no viaje en la URL (Google Analytics de la web la vería).
 */
export const DOMAIN_QUERY_COOKIE = 'cld_dq';
const MAX = 120;

export function cleanQuery(raw: unknown): string {
  return typeof raw === 'string' ? raw.replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, MAX) : '';
}

export async function saveDomainQuery(query: string): Promise<void> {
  (await cookies()).set(DOMAIN_QUERY_COOKIE, encodeURIComponent(cleanQuery(query)), {
    httpOnly: true,
    secure: env().NODE_ENV === 'production',
    sameSite: 'lax',
    path: '/comprar/',
    maxAge: 30 * 60,
  });
}

export async function readDomainQuery(): Promise<string> {
  const raw = (await cookies()).get(DOMAIN_QUERY_COOKIE)?.value;
  if (!raw) return '';
  try {
    return cleanQuery(decodeURIComponent(raw));
  } catch {
    return '';
  }
}
