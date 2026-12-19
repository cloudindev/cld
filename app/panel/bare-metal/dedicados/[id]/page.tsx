import type { Metadata } from 'next';
import { UnderConstruction } from '@/components/panel/ui';
import { orNotFound, requireOwnedService } from '@/server/guards/ownership';
import { requirePanelContext } from '@/server/panel/context';

export const metadata: Metadata = { title: "Servidor dedicado" };

// /panel/bare-metal/dedicados/[id]/ · marcador del área «baremetal» (docs/panel/areas.md). El guarda de propiedad ya está puesto:
// si el elemento no es del cliente de la sesión, 404. Sustituye solo el contenido.
export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const ctx = await requirePanelContext();
  await orNotFound(requireOwnedService(ctx, id));
  return (
    <UnderConstruction
      area="baremetal"
      title="Servidor dedicado"
      intro="La ficha del servidor dedicado."
      planned={["Recursos, IP y complementos","Cambio de plan y cancelación"]}
      crumbs={[{"href":"/panel/bare-metal/vps/","label":"Bare Metal"},{"href":"/panel/bare-metal/dedicados/","label":"Servidores dedicados"},{"label":"Ficha"}]}
    />
  );
}
