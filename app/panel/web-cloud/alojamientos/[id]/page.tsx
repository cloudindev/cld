import type { Metadata } from 'next';
import { UnderConstruction } from '@/components/panel/ui';
import { orNotFound, requireOwnedService } from '@/server/guards/ownership';
import { requirePanelContext } from '@/server/panel/context';

export const metadata: Metadata = { title: "Alojamiento" };

// /panel/web-cloud/alojamientos/[id]/ · marcador del área «webcloud» (docs/panel/areas.md). El guarda de propiedad ya está puesto:
// si el elemento no es del cliente de la sesión, 404. Sustituye solo el contenido.
export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const ctx = await requirePanelContext();
  await orNotFound(requireOwnedService(ctx, id));
  return (
    <UnderConstruction
      area="webcloud"
      title="Alojamiento"
      intro="La ficha del alojamiento, con todo lo que se puede hacer sin entrar en Plesk."
      planned={["Correo, FTP y bases de datos","Dominios, subdominios y alias","WordPress y apps","Copias de seguridad, PHP, SSL y seguridad","Ficheros, SSH, cron y phpMyAdmin: por ticket"]}
      crumbs={[{"href":"/panel/web-cloud/alojamientos/","label":"Web Cloud"},{"href":"/panel/web-cloud/alojamientos/","label":"Alojamientos"},{"label":"Ficha"}]}
    />
  );
}
