import type { Metadata } from 'next';
import { UnderConstruction } from '@/components/panel/ui';

export const metadata: Metadata = { title: "Formas de pago" };

// /panel/formas-de-pago/ · marcador del área «cuenta» (docs/panel/areas.md). La sesión la exige el layout del panel.
export default function Page() {
  return (
    <UnderConstruction
      area="cuenta"
      title="Formas de pago"
      intro="Las tarjetas y cuentas con las que pagas tus servicios."
      planned={["Añadir tarjeta (Stripe, sin que el número pase por nuestros servidores)","Cuenta bancaria para domiciliación","Elegir la predeterminada y borrar"]}
      crumbs={[{"href":"/panel/","label":"Inicio"},{"label":"Formas de pago"}]}
    />
  );
}
