import type { Metadata } from 'next';
import { UnderConstruction } from '@/components/panel/ui';

export const metadata: Metadata = { title: "Correo" };

// /panel/web-cloud/correo/ · marcador del área «webcloud» (docs/panel/areas.md). La sesión la exige el layout del panel.
export default function Page() {
  return (
    <UnderConstruction
      area="webcloud"
      title="Correo"
      intro="Tus planes de correo profesional y todos tus buzones."
      planned={["Buzones (crear, cuota, contraseña, borrar)","Alias, redirecciones y autorrespuesta","Antispam y enlace al webmail"]}
      crumbs={[{"href":"/panel/web-cloud/alojamientos/","label":"Web Cloud"},{"label":"Correo"}]}
    />
  );
}
