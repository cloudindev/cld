import { NextResponse } from 'next/server';
import { panelContext } from '@/server/panel/context';

// GET /api/sesion/ · ¿hay sesión? Lo usa la cabecera de la web (páginas estáticas) para cambiar
// «Iniciar sesión» por el menú de la cuenta. Solo devuelve el nombre de pila al propio dueño de la cookie.
export const dynamic = 'force-dynamic';

export async function GET() {
  const ctx = await panelContext();
  const body = ctx ? { authenticated: true, name: (ctx.displayName ?? ctx.email.split('@')[0] ?? '').slice(0, 40) } : { authenticated: false };
  return NextResponse.json(body, { headers: { 'Cache-Control': 'private, no-store' } });
}
