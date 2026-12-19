import type { Metadata } from 'next';
import { UnderConstruction } from '@/components/panel/ui';

export const metadata: Metadata = { title: "Mi cuenta" };

// /panel/cuenta/ · marcador del área «cuenta» (docs/panel/areas.md). La sesión la exige el layout del panel.
export default function Page() {
  return (
    <UnderConstruction
      area="cuenta"
      title="Mi cuenta"
      intro="Tus datos de facturación, los contactos de tu empresa y la seguridad del acceso."
      planned={["Datos de facturación (nombre, empresa, NIF, dirección) sincronizados con WHMCS","Contactos y a quién llegan las facturas","Verificación en dos pasos (TOTP) y códigos de recuperación","Sesiones abiertas"]}
      crumbs={[{"href":"/panel/","label":"Inicio"},{"label":"Mi cuenta"}]}
    />
  );
}
