import type { Metadata } from 'next';
import { UnderConstruction } from '@/components/panel/ui';

export const metadata: Metadata = { title: "Alojamientos" };

// /panel/web-cloud/alojamientos/ · marcador del área «webcloud» (docs/panel/areas.md). La sesión la exige el layout del panel.
export default function Page() {
  return (
    <UnderConstruction
      area="webcloud"
      title="Alojamientos"
      intro="Tus planes de hosting."
      planned={["Lista con dominio, plan, servidor y consumo","Ficha con pestañas: resumen, correo, FTP, bases de datos, dominios, apps, copias, servidor y seguridad"]}
      crumbs={[{"href":"/panel/web-cloud/alojamientos/","label":"Web Cloud"},{"label":"Alojamientos"}]}
    />
  );
}
