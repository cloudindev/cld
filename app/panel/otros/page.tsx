import type { Metadata } from 'next';
import { UnderConstruction } from '@/components/panel/ui';

export const metadata: Metadata = { title: "Servicios y productos" };

// /panel/otros/ · marcador del área «baremetal» (docs/panel/areas.md). La sesión la exige el layout del panel.
export default function Page() {
  return (
    <UnderConstruction
      area="baremetal"
      title="Servicios y productos"
      intro="Servicios de agencia (SEO, Ads, redes sociales, diseño web, Kit Digital) y productos sin gestión automática."
      planned={["Lista con estado, vencimiento e importe","Abrir un ticket sobre cualquiera de ellos"]}
      crumbs={[{"href":"/panel/otros/","label":"Otros"},{"label":"Servicios y productos"}]}
    />
  );
}
