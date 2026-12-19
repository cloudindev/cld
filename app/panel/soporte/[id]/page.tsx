import type { Metadata } from 'next';
import { UnderConstruction } from '@/components/panel/ui';
import { orNotFound, requireOwnedTicket } from '@/server/guards/ownership';
import { requirePanelContext } from '@/server/panel/context';

export const metadata: Metadata = { title: "Ticket" };

// /panel/soporte/[id]/ · marcador del área «soporte» (docs/panel/areas.md). El guarda de propiedad ya está puesto:
// si el elemento no es del cliente de la sesión, 404. Sustituye solo el contenido.
export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const ctx = await requirePanelContext();
  await orNotFound(requireOwnedTicket(ctx, id));
  return (
    <UnderConstruction
      area="soporte"
      title="Ticket"
      intro="La conversación del ticket."
      planned={["Mensajes y adjuntos","Responder","Cerrar"]}
      crumbs={[{"href":"/panel/","label":"Inicio"},{"href":"/panel/soporte/","label":"Soporte"},{"label":"Ticket"}]}
    />
  );
}
