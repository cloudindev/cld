import type { Metadata } from 'next';
import { uiStyles as s } from '@/components/panel/ui';
import { MailboxesView } from '@/components/panel/webcloud/Mail';
import { orNotFound } from '@/server/guards/ownership';
import { requireHosting } from '@/server/webcloud/hosting';

export const metadata: Metadata = { title: 'Correo del alojamiento' };

// /panel/web-cloud/alojamientos/[id]/correo/ · buzones del alojamiento (Plesk XML `mail`). Área webcloud.
export default async function HostingMailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const page = await orNotFound(requireHosting(id, 'hosting'));
  return (
    <div className={s.stack}>
      <MailboxesView page={page} />
    </div>
  );
}
