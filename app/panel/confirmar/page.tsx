import type { Metadata } from 'next';
import { Card, PageHeader } from '@/components/panel/ui';
import { ReauthForm } from '@/components/panel/ReauthForm';
import { requirePanelContext } from '@/server/panel/context';

export const metadata: Metadata = { title: 'Confirma que eres tú' };

// /panel/confirmar/?next=… · confirmación de identidad antes de una acción sensible (código de
// transferencia, contactos del dominio, borrar un buzón…). Ver server/auth/reauth.ts. Área «base».
export default async function ConfirmPage() {
  const ctx = await requirePanelContext('/panel/confirmar/');
  return (
    <>
      <PageHeader title="Confirma que eres tú" description="Por seguridad, antes de esta acción tienes que volver a escribir tu contraseña." crumbs={[{ href: '/panel/', label: 'Inicio' }, { label: 'Confirmar' }]} />
      <Card>
        <ReauthForm totpEnabled={ctx.totpEnabled} />
      </Card>
    </>
  );
}
