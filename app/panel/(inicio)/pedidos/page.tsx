import type { Metadata } from 'next';
import { UnderConstruction } from '@/components/panel/ui';

export const metadata: Metadata = { title: "Pedidos" };

// /panel/pedidos/ · marcador del área «cuenta» (docs/panel/areas.md). La sesión la exige el layout del panel.
export default function Page() {
  return (
    <UnderConstruction
      area="cuenta"
      title="Pedidos"
      intro="Tus pedidos y su estado, desde que los haces hasta que el servicio está activo."
      planned={["Lista de pedidos con estado de pago y de alta","Factura de cada pedido"]}
      crumbs={[{"href":"/panel/","label":"Inicio"},{"label":"Pedidos"}]}
    />
  );
}
