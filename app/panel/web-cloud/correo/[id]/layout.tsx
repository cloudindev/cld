import { uiStyles as s } from '@/components/panel/ui';
import { FlashNotice } from '@/components/panel/webcloud/Flash';
import { HostingHeader } from '@/components/panel/webcloud/HostingHeader';
import { orNotFound } from '@/server/guards/ownership';
import { requireHosting } from '@/server/webcloud/hosting';

// /panel/web-cloud/correo/[id]/… · cabecera del plan de correo. Guarda de propiedad aquí y en cada página
// (misma petición, misma caché): un id ajeno da el 404 del panel. Área webcloud.
export default async function MailPlanLayout({ children, params }: { children: React.ReactNode; params: Promise<{ id: string }> }) {
  const { id } = await params;
  const page = await orNotFound(requireHosting(id, 'email'));
  return (
    <div className={s.stack}>
      <HostingHeader page={page} />
      <FlashNotice />
      {children}
    </div>
  );
}
