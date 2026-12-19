import type { Metadata } from 'next';
import { UnderConstruction } from '@/components/panel/ui';

export const metadata: Metadata = { title: "Servidores dedicados" };

// /panel/bare-metal/dedicados/ · marcador del área «baremetal» (docs/panel/areas.md). La sesión la exige el layout del panel.
export default function Page() {
  return (
    <UnderConstruction
      area="baremetal"
      title="Servidores dedicados"
      intro="Tus servidores dedicados."
      planned={["Lista y ficha","IP adicionales y complementos","Gestión por ticket hasta que haya API"]}
      crumbs={[{"href":"/panel/bare-metal/vps/","label":"Bare Metal"},{"label":"Servidores dedicados"}]}
    />
  );
}
