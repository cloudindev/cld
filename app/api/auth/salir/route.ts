import { NextResponse } from 'next/server';
import { audit } from '@/server/audit';
import { destroySession } from '@/server/auth/session';
import { panelContext } from '@/server/panel/context';
import { assertSameOrigin } from '@/server/security/request';
import { CrossOriginError } from '@/server/security/origin';

// POST /api/auth/salir/ · cerrar sesión (solo POST y desde la propia web: un enlace en otra página no
// puede cerrar la sesión de nadie). Revoca la fila de la sesión y borra las cookies.
export async function POST(request: Request) {
  try {
    await assertSameOrigin();
  } catch (error) {
    if (error instanceof CrossOriginError) return NextResponse.json({ error: 'origen no permitido' }, { status: 403 });
    throw error;
  }
  const ctx = await panelContext();
  await destroySession();
  if (ctx) await audit({ accountId: ctx.accountId, whmcsClientId: ctx.clientId, action: 'auth.logout', result: 'success' });
  return NextResponse.redirect(new URL('/iniciar-sesion/?salida=1', request.url), { status: 303 });
}
