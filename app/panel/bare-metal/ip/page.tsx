import type { Metadata } from 'next';
import { UnderConstruction } from '@/components/panel/ui';

export const metadata: Metadata = { title: "IP" };

// /panel/bare-metal/ip/ · marcador del área «baremetal» (docs/panel/areas.md). La sesión la exige el layout del panel.
export default function Page() {
  return (
    <UnderConstruction
      area="baremetal"
      title="IP"
      intro="Tus direcciones IP adicionales."
      planned={["Lista de IP y a qué servidor van","Pedir más IP"]}
      crumbs={[{"href":"/panel/bare-metal/vps/","label":"Bare Metal"},{"label":"IP"}]}
    />
  );
}
