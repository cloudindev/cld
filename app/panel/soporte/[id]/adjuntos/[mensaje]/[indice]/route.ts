import { NextResponse } from 'next/server';
import { attachmentFor } from '@/server/soporte/actions';
import { requireActionContext, UnauthenticatedError } from '@/server/panel/context';
import { contentDisposition, downloadContentType } from '@/server/soporte/rules';

// GET /panel/soporte/<id>/adjuntos/<mensaje>/<índice>/ · descarga un adjunto de un ticket propio.
// Guardas: sesión → requireOwnedTicket → el mensaje y el índice son de ESE ticket. Siempre como descarga
// (nunca se pinta en la página) y con una CSP que no deja ejecutar nada.
export const dynamic = 'force-dynamic';

const NOT_FOUND = () => new NextResponse('No encontrado', { status: 404, headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'private, no-store' } });

export async function GET(request: Request, { params }: { params: Promise<{ id: string; mensaje: string; indice: string }> }): Promise<Response> {
  const { id, mensaje, indice } = await params;
  let ctx;
  try {
    ctx = await requireActionContext();
  } catch (error) {
    if (error instanceof UnauthenticatedError) return NextResponse.redirect(new URL(`/iniciar-sesion/?next=${encodeURIComponent('/panel/soporte/')}`, request.url), 303);
    throw error;
  }
  const r = await attachmentFor(ctx, id, mensaje, indice);
  if (!r.ok) {
    if (r.reason === 'not_found') return NOT_FOUND();
    return new NextResponse(r.error, { status: r.reason === 'rate_limited' ? 429 : 503, headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'private, no-store' } });
  }
  const body = new Blob([r.data.bytes.slice().buffer as ArrayBuffer]);
  return new NextResponse(body, {
    status: 200,
    headers: {
      'Content-Type': downloadContentType(r.data.filename),
      'Content-Disposition': contentDisposition(r.data.filename),
      'Content-Length': String(r.data.bytes.byteLength),
      'Cache-Control': 'private, no-store',
      'X-Content-Type-Options': 'nosniff',
      'Content-Security-Policy': "default-src 'none'; sandbox",
    },
  });
}
