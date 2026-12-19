import { TabNav } from '@/components/panel/ui/TabNav';
import { uiStyles as s } from '@/components/panel/ui';
import { FlashNotice } from '@/components/panel/webcloud/Flash';
import { HostingHeader } from '@/components/panel/webcloud/HostingHeader';
import { orNotFound } from '@/server/guards/ownership';
import { requireHosting } from '@/server/webcloud/hosting';
import { hostingTabs } from '@/server/webcloud/policy';

// /panel/web-cloud/alojamientos/[id]/… · cabecera y pestañas de la ficha. El guarda de propiedad corre aquí
// y otra vez en cada pestaña (misma petición, misma caché): un id ajeno da el 404 del panel. Área webcloud.
export default async function HostingLayout({ children, params }: { children: React.ReactNode; params: Promise<{ id: string }> }) {
  const { id } = await params;
  const page = await orNotFound(requireHosting(id, 'hosting'));
  return (
    <div className={s.stack}>
      <HostingHeader page={page} />
      {page.ref && <TabNav tabs={hostingTabs(page.base)} label="Secciones del alojamiento" />}
      <FlashNotice />
      {children}
    </div>
  );
}
