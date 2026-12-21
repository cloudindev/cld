import { NextResponse } from 'next/server';
import { safeInternalPath } from '@/lib/checkoutBounce';

// GET /comprar/ir/?a=/comprar/dominio/ · destino de las redirecciones de las Server Actions de la compra
// (lib/checkoutBounce.ts, NOTAS.md, punto 60).
// - Next lo pide en el servidor justo después de la acción (cabecera `RSC: 1`): se contesta vacío, sin RSC,
//   y así el navegador hace una navegación completa en vez de pintar la página a medio llegar.
// - El navegador, en esa navegación completa: 303 al destino (solo rutas internas).
export const dynamic = 'force-dynamic';

export function GET(request: Request) {
  if (request.headers.get('rsc') === '1') {
    return new Response(null, { status: 204, headers: { 'cache-control': 'no-store' } });
  }
  const to = safeInternalPath(new URL(request.url).searchParams.get('a')) ?? '/comprar/';
  const res = NextResponse.redirect(new URL(to, request.url), { status: 303 });
  res.headers.set('cache-control', 'no-store');
  res.headers.set('x-robots-tag', 'noindex, nofollow');
  return res;
}
