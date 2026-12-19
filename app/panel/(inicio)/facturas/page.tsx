import type { Metadata } from 'next';
import { UnderConstruction } from '@/components/panel/ui';

export const metadata: Metadata = { title: "Facturas" };

// /panel/facturas/ · marcador del área «cuenta» (docs/panel/areas.md). La sesión la exige el layout del panel.
export default function Page() {
  return (
    <UnderConstruction
      area="cuenta"
      title="Facturas"
      intro="Aquí verás todas tus facturas, las pendientes primero, con su PDF y la opción de pagarlas."
      planned={["Lista con filtros por estado y año","Descarga en PDF","Pagar con tarjeta (Stripe) o con el saldo a favor","Transferencia y domiciliación: instrucciones y estado"]}
      crumbs={[{"href":"/panel/","label":"Inicio"},{"label":"Facturas"}]}
    />
  );
}
