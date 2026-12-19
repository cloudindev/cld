import { field, handlePost } from '@/server/soporte/http';
import { openTicketFor } from '@/server/soporte/actions';

// POST /panel/soporte/nuevo/enviar/ · abre un ticket (con adjuntos). Mismo origen + sesión + guardas en
// server/soporte (servicio o dominio asociado, departamento de la lista, límites de uso y auditoría).
export const dynamic = 'force-dynamic';

export async function POST(request: Request): Promise<Response> {
  return handlePost(request, '/panel/soporte/nuevo/', async (ctx, form, files) => {
    const r = await openTicketFor(ctx, {
      departmentId: field(form, 'departmentId'),
      subject: field(form, 'subject'),
      message: field(form, 'message'),
      priority: field(form, 'priority'),
      related: field(form, 'related'),
      files,
    });
    return r.ok ? { ok: true, data: { redirect: `/panel/soporte/${r.data.ticketId}/?enviado=nuevo` } } : r;
  });
}
