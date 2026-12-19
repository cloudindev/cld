import type { Metadata } from 'next';
import { UnderConstruction } from '@/components/panel/ui';

export const metadata: Metadata = { title: "Mis dominios" };

// /panel/dominios/ · marcador del área «dominios» (docs/panel/areas.md). La sesión la exige el layout del panel.
export default function Page() {
  return (
    <UnderConstruction
      area="dominios"
      title="Mis dominios"
      intro="Todos tus dominios, sus vencimientos y su estado."
      planned={["Lista con vencimiento, renovación automática y registrador","Ficha con DNS, servidores DNS, contactos, bloqueo, código de transferencia, DNSSEC, redirecciones y renovación"]}
      crumbs={[{"href":"/panel/dominios/","label":"Dominios"},{"label":"Mis dominios"}]}
    />
  );
}
