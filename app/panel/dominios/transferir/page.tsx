import type { Metadata } from 'next';
import { UnderConstruction } from '@/components/panel/ui';

export const metadata: Metadata = { title: "Transferir un dominio" };

// /panel/dominios/transferir/ · marcador del área «dominios» (docs/panel/areas.md). La sesión la exige el layout del panel.
export default function Page() {
  return (
    <UnderConstruction
      area="dominios"
      title="Transferir un dominio"
      intro="Trae a Cloudin un dominio que tienes en otro proveedor."
      planned={["Comprobación del dominio y del código de transferencia","Pedido y seguimiento de la transferencia"]}
      crumbs={[{"href":"/panel/dominios/","label":"Dominios"},{"label":"Transferir"}]}
    />
  );
}
