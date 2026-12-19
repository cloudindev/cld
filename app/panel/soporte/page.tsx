import type { Metadata } from 'next';
import { UnderConstruction } from '@/components/panel/ui';

export const metadata: Metadata = { title: "Soporte" };

// /panel/soporte/ · marcador del área «soporte» (docs/panel/areas.md). La sesión la exige el layout del panel.
export default function Page() {
  return (
    <UnderConstruction
      area="soporte"
      title="Soporte"
      intro="Tus tickets de soporte y sus respuestas."
      planned={["Lista de tickets con su estado","Responder y adjuntar archivos","Cerrar un ticket"]}
      crumbs={[{"href":"/panel/","label":"Inicio"},{"label":"Soporte"}]}
    />
  );
}
