import type { Metadata } from 'next';
import { UnderConstruction } from '@/components/panel/ui';
import { orNotFound, requireOwnedService } from '@/server/guards/ownership';
import { requirePanelContext } from '@/server/panel/context';

export const metadata: Metadata = { title: "Plan de correo" };

// /panel/web-cloud/correo/[id]/ · marcador del área «webcloud» (docs/panel/areas.md). El guarda de propiedad ya está puesto:
// si el elemento no es del cliente de la sesión, 404. Sustituye solo el contenido.
export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const ctx = await requirePanelContext();
  await orNotFound(requireOwnedService(ctx, id));
  return (
    <UnderConstruction
      area="webcloud"
      title="Plan de correo"
      intro="Los buzones de este plan de correo."
      planned={["Buzones, alias y redirecciones","Autorrespuesta y antispam"]}
      crumbs={[{"href":"/panel/web-cloud/alojamientos/","label":"Web Cloud"},{"href":"/panel/web-cloud/correo/","label":"Correo"},{"label":"Ficha"}]}
    />
  );
}
