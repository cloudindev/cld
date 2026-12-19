import { NextResponse, type NextRequest } from 'next/server';

// Primer filtro del panel: sin cookie de sesión no se entra en /panel (redirige al acceso con ?next=).
// La comprobación de verdad (sesión viva en la base de datos, cliente de WHMCS) la hace el layout del panel
// en cada petición: el middleware corre en el edge y no consulta la base de datos.
export function middleware(request: NextRequest) {
  if (!request.cookies.get('cld_session')?.value) {
    const url = request.nextUrl.clone();
    const next = request.nextUrl.pathname + request.nextUrl.search;
    url.pathname = '/iniciar-sesion/';
    url.search = `?next=${encodeURIComponent(next)}`;
    return NextResponse.redirect(url);
  }
  return NextResponse.next();
}

export const config = { matcher: ['/panel', '/panel/:path*'] };
