import type { Metadata } from 'next';
import { UnderConstruction } from '@/components/panel/ui';

export const metadata: Metadata = { title: "Saldo" };

// /panel/saldo/ · marcador del área «cuenta» (docs/panel/areas.md). La sesión la exige el layout del panel.
export default function Page() {
  return (
    <UnderConstruction
      area="cuenta"
      title="Saldo"
      intro="Tu saldo a favor y sus movimientos."
      planned={["Saldo disponible","Movimientos (abonos y pagos)","Aplicar el saldo a una factura"]}
      crumbs={[{"href":"/panel/","label":"Inicio"},{"label":"Saldo"}]}
    />
  );
}
