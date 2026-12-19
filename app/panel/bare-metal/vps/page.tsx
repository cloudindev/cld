import type { Metadata } from 'next';
import { UnderConstruction } from '@/components/panel/ui';

export const metadata: Metadata = { title: "VPS" };

// /panel/bare-metal/vps/ · marcador del área «baremetal» (docs/panel/areas.md). La sesión la exige el layout del panel.
export default function Page() {
  return (
    <UnderConstruction
      area="baremetal"
      title="VPS"
      intro="Tus servidores VPS."
      planned={["Lista con estado, IP y vencimiento","Ficha con recursos y complementos (snapshots, backups)","Cambio de plan y cancelación","Gestión (encender, reiniciar, consola) cuando haya API del proveedor; mientras tanto, ticket"]}
      crumbs={[{"href":"/panel/bare-metal/vps/","label":"Bare Metal"},{"label":"VPS"}]}
    />
  );
}
