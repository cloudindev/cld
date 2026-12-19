import type { Metadata } from 'next';
import { uiStyles as s } from '@/components/panel/ui';
import { MailboxesView } from '@/components/panel/webcloud/Mail';
import { orNotFound } from '@/server/guards/ownership';
import { requireHosting } from '@/server/webcloud/hosting';

export const metadata: Metadata = { title: 'Plan de correo' };

// /panel/web-cloud/correo/[id]/ · plan de solo correo: sus buzones (Plesk XML `mail`). Guarda de propiedad
// en requireHosting: un id ajeno da 404; un alojamiento con web redirige a su ficha. Área webcloud.
export default async function MailPlanPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const page = await orNotFound(requireHosting(id, 'email'));
  return (
    <div className={s.stack}>
      <MailboxesView page={page} />
    </div>
  );
}
