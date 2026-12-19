import type { Metadata } from 'next';
import { UnderConstruction } from '@/components/panel/ui';
import { orNotFound, requireOwnedInvoice } from '@/server/guards/ownership';
import { requirePanelContext } from '@/server/panel/context';

export const metadata: Metadata = { title: "Factura" };

// /panel/facturas/[id]/ · marcador del área «cuenta» (docs/panel/areas.md). El guarda de propiedad ya está puesto:
// si el elemento no es del cliente de la sesión, 404. Sustituye solo el contenido.
export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const ctx = await requirePanelContext();
  await orNotFound(requireOwnedInvoice(ctx, id));
  return (
    <UnderConstruction
      area="cuenta"
      title="Factura"
      intro="El detalle de la factura: conceptos, impuestos, pagos y su PDF."
      planned={["Conceptos e impuestos","Pagos aplicados","Pagar o aplicar saldo","Descargar PDF"]}
      crumbs={[{"href":"/panel/","label":"Inicio"},{"href":"/panel/facturas/","label":"Facturas"},{"label":"Detalle"}]}
    />
  );
}
