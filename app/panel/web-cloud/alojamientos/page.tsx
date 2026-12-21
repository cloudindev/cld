import type { Metadata } from 'next';
import Link from 'next/link';
import { HardDrive } from 'lucide-react';
import { buttonClass, Card, DataTable, EmptyState, ErrorState, PageHeader, StatusBadge, uiStyles as s } from '@/components/panel/ui';
import { UsageBar, webcloudStyles as w } from '@/components/panel/webcloud/parts';
import { formatDate } from '@/lib/panel/format';
import { requirePanelContext } from '@/server/panel/context';
import { isCurrentService, servicesIn } from '@/server/panel/services';
import { customerMessageOf } from '@/server/providers/errors';

export const metadata: Metadata = { title: 'Alojamientos' };

// /panel/web-cloud/alojamientos/ · lista de alojamientos del cliente (WHMCS; sin llamar a Plesk). Área webcloud.
export default async function HostingListPage() {
  const ctx = await requirePanelContext('/panel/web-cloud/alojamientos/');
  let rows;
  try {
    rows = (await servicesIn(ctx.clientId, 'web-cloud', 'hosting')).filter(isCurrentService).sort((a, b) => Number(b.status === 'Active') - Number(a.status === 'Active') || (a.domain ?? '').localeCompare(b.domain ?? ''));
  } catch (error) {
    return (
      <>
        <PageHeader title="Alojamientos" crumbs={[{ href: '/panel/web-cloud/alojamientos/', label: 'Web Cloud' }, { label: 'Alojamientos' }]} />
        <Card><ErrorState message={customerMessageOf(error)} /></Card>
      </>
    );
  }
  return (
    <div className={s.stack}>
      <PageHeader
        title="Alojamientos"
        description="Tus planes de hosting: correo, FTP, bases de datos, WordPress, copias, PHP y certificados, sin entrar en Plesk."
        crumbs={[{ href: '/panel/web-cloud/alojamientos/', label: 'Web Cloud' }, { label: 'Alojamientos' }]}
        actions={<a href="/hosting/" className={buttonClass('secondary')}>Contratar otro alojamiento</a>}
      />
      <Card flush>
        {rows.length === 0 ? (
          <EmptyState icon={<HardDrive size={26} />} title="No tienes alojamientos" text="Cuando contrates un plan de hosting lo verás aquí y podrás gestionarlo entero desde el panel." action={<a href="/hosting/" className={buttonClass('primary')}>Ver planes de hosting</a>} />
        ) : (
          <DataTable
            caption="Alojamientos"
            rows={rows}
            rowKey={r => r.serviceId}
            columns={[
              { key: 'domain', label: 'Dominio', primary: true, render: r => <><Link href={`/panel/web-cloud/alojamientos/${r.serviceId}/`}>{r.domain ?? `Servicio n.º ${r.serviceId}`}</Link><div className={s.muted} style={{ fontSize: 12, fontWeight: 400 }}>{r.productName}</div></> },
              { key: 'status', label: 'Estado', render: r => <StatusBadge status={r.status} /> },
              { key: 'disk', label: 'Disco', render: r => <div style={{ minWidth: 150 }}><UsageBar label="Disco" usedMb={r.usage.diskMb} limitMb={r.usage.diskLimitMb} /></div> },
              { key: 'server', label: 'Servidor', render: r => <span className={w.mono}>{r.serverHostname ?? '—'}</span> },
              { key: 'due', label: 'Renovación', nowrap: true, render: r => formatDate(r.nextDueDate) },
              { key: 'go', label: 'Gestionar', align: 'right', render: r => <Link href={`/panel/web-cloud/alojamientos/${r.serviceId}/`} className={buttonClass('secondary', true)} aria-label={`Gestionar ${r.domain ?? r.serviceId}`}>Gestionar</Link> },
            ]}
          />
        )}
      </Card>
    </div>
  );
}
