import { field, handlePost } from '@/server/soporte/http';
import { replyToTicket } from '@/server/soporte/actions';

// POST /panel/soporte/<id>/responder/ · responde a un ticket propio (guarda requireOwnedTicket en la acción).
export const dynamic = 'force-dynamic';

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }): Promise<Response> {
  const { id } = await params;
  const back = /^\d{1,10}$/.test(id) ? `/panel/soporte/${id}/` : '/panel/soporte/';
  return handlePost(request, back, async (ctx, form, files) => {
    const r = await replyToTicket(ctx, id, { message: field(form, 'message'), files });
    return r.ok ? { ok: true, data: { redirect: `/panel/soporte/${r.data.ticketId}/?enviado=respuesta#ultimo` } } : r;
  });
}
