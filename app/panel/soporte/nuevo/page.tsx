import type { Metadata } from 'next';
import { UnderConstruction } from '@/components/panel/ui';

export const metadata: Metadata = { title: "Abrir un ticket" };

// /panel/soporte/nuevo/ · marcador del área «soporte» (docs/panel/areas.md). La sesión la exige el layout del panel.
export default function Page() {
  return (
    <UnderConstruction
      area="soporte"
      title="Abrir un ticket"
      intro="Cuéntanos qué necesitas y lo vemos."
      planned={["Departamento, asunto y mensaje","Servicio o dominio relacionado (se rellena solo si vienes desde su ficha)","Adjuntos"]}
      crumbs={[{"href":"/panel/","label":"Inicio"},{"href":"/panel/soporte/","label":"Soporte"},{"label":"Nuevo ticket"}]}
    />
  );
}
