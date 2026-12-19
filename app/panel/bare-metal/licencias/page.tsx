import type { Metadata } from 'next';
import { UnderConstruction } from '@/components/panel/ui';

export const metadata: Metadata = { title: "Licencias" };

// /panel/bare-metal/licencias/ · marcador del área «baremetal» (docs/panel/areas.md). La sesión la exige el layout del panel.
export default function Page() {
  return (
    <UnderConstruction
      area="baremetal"
      title="Licencias"
      intro="Tus licencias de servidor (Plesk y otras)."
      planned={["Lista con el servidor al que se aplican","Renovación y cancelación"]}
      crumbs={[{"href":"/panel/bare-metal/vps/","label":"Bare Metal"},{"label":"Licencias"}]}
    />
  );
}
