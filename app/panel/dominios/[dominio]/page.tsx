import type { Metadata } from 'next';
import { UnderConstruction } from '@/components/panel/ui';
import { orNotFound, requireOwnedDomainByName } from '@/server/guards/ownership';
import { requirePanelContext } from '@/server/panel/context';

export const metadata: Metadata = { title: "Dominio" };

// /panel/dominios/[dominio]/ · marcador del área «dominios» (docs/panel/areas.md). El guarda de propiedad ya está puesto:
// si el elemento no es del cliente de la sesión, 404. Sustituye solo el contenido.
export default async function Page({ params }: { params: Promise<{ dominio: string }> }) {
  const { dominio } = await params;
  const ctx = await requirePanelContext();
  await orNotFound(requireOwnedDomainByName(ctx, dominio));
  return (
    <UnderConstruction
      area="dominios"
      title="Dominio"
      intro="La ficha del dominio."
      planned={["Zona DNS (según dónde estén sus servidores DNS)","Servidores DNS, bloqueo y código de transferencia","Contactos y privacidad","DNSSEC, redirecciones y renovación"]}
      crumbs={[{"href":"/panel/dominios/","label":"Dominios"},{"href":"/panel/dominios/","label":"Mis dominios"},{"label":"Ficha"}]}
    />
  );
}
