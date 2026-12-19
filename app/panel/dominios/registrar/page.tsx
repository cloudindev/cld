import type { Metadata } from 'next';
import { UnderConstruction } from '@/components/panel/ui';

export const metadata: Metadata = { title: "Registrar un dominio" };

// /panel/dominios/registrar/ · marcador del área «dominios» (docs/panel/areas.md). La sesión la exige el layout del panel.
export default function Page() {
  return (
    <UnderConstruction
      area="dominios"
      title="Registrar un dominio"
      intro="Busca un dominio libre y regístralo (se registra con DonDominio)."
      planned={["Buscador con sugerencias de extensiones y precios","Añadir al carrito y pagar"]}
      crumbs={[{"href":"/panel/dominios/","label":"Dominios"},{"label":"Registrar"}]}
    />
  );
}
