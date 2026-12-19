import { handlePost } from '@/server/soporte/http';
import { closeTicketFor } from '@/server/soporte/actions';

// POST /panel/soporte/<id>/cerrar/ · cierra un ticket propio (guarda requireOwnedTicket en la acción).
export const dynamic = 'force-dynamic';

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }): Promise<Response> {
  const { id } = await params;
  const back = /^\d{1,10}$/.test(id) ? `/panel/soporte/${id}/` : '/panel/soporte/';
  return handlePost(request, back, async ctx => {
    const r = await closeTicketFor(ctx, id);
    return r.ok ? { ok: true, data: { redirect: `/panel/soporte/${r.data.ticketId}/?enviado=cerrado` } } : r;
  });
}
