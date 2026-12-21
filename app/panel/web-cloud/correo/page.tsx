import type { Metadata } from 'next';
import Link from 'next/link';
import { Mail } from 'lucide-react';
import { buttonClass, Card, DataTable, EmptyState, ErrorState, OpenTicketButton, PageHeader, StatusBadge, uiStyles as s } from '@/components/panel/ui';
import { formatDate } from '@/lib/panel/format';
import { requirePanelContext } from '@/server/panel/context';
import { isCurrentService, servicesIn } from '@/server/panel/services';
import { customerMessageOf } from '@/server/providers/errors';

export const metadata: Metadata = { title: 'Correo' };

// /panel/web-cloud/correo/ · planes de solo correo y acceso al correo de cada alojamiento. Área webcloud.
export default async function MailListPage() {
  const ctx = await requirePanelContext('/panel/web-cloud/correo/');
  const crumbs = [{ href: '/panel/web-cloud/alojamientos/', label: 'Web Cloud' }, { label: 'Correo' }];
  let plans, hostings;
  try {
    [plans, hostings] = await Promise.all([servicesIn(ctx.clientId, 'web-cloud', 'email'), servicesIn(ctx.clientId, 'web-cloud', 'hosting')]);
    plans = plans.filter(isCurrentService);
  } catch (error) {
    return (
      <>
        <PageHeader title="Correo" crumbs={crumbs} />
        <Card><ErrorState message={customerMessageOf(error)} /></Card>
      </>
    );
  }
  const activeHostings = hostings.filter(h => h.status === 'Active' || h.status === 'Suspended');
  return (
    <div className={s.stack}>
      <PageHeader title="Correo" description="Tus buzones de correo profesional: crea direcciones, cambia contraseñas, alias, reenvíos y respuestas automáticas." crumbs={crumbs} />
      <Card title="Planes de correo" flush>
        {plans.length === 0 ? (
          <EmptyState icon={<Mail size={26} />} title="No tienes planes de solo correo" text="El correo de tus alojamientos está más abajo. Si quieres correo profesional sin web, ábrenos un ticket comercial." action={<OpenTicketButton label="Pedir correo profesional" department="comercial" subject="Correo profesional sin alojamiento" small />} />
        ) : (
          <DataTable
            caption="Planes de correo"
            rows={plans}
            rowKey={p => p.serviceId}
            columns={[
              { key: 'domain', label: 'Dominio', primary: true, render: p => <><Link href={`/panel/web-cloud/correo/${p.serviceId}/`}>{p.domain ?? `Servicio n.º ${p.serviceId}`}</Link><div className={s.muted} style={{ fontSize: 12, fontWeight: 400 }}>{p.productName}</div></> },
              { key: 'status', label: 'Estado', render: p => <StatusBadge status={p.status} /> },
              { key: 'due', label: 'Renovación', nowrap: true, render: p => formatDate(p.nextDueDate) },
              { key: 'go', label: 'Buzones', align: 'right', render: p => <Link href={`/panel/web-cloud/correo/${p.serviceId}/`} className={buttonClass('secondary', true)} aria-label={`Buzones de ${p.domain ?? p.serviceId}`}>Ver buzones</Link> },
            ]}
          />
        )}
      </Card>
      <Card title="Correo incluido en tus alojamientos" flush>
        {activeHostings.length === 0 ? (
          <EmptyState title="Ningún alojamiento con correo" text="Cada plan de hosting incluye buzones con su dominio." />
        ) : (
          <DataTable
            caption="Alojamientos con correo"
            rows={activeHostings}
            rowKey={h => h.serviceId}
            columns={[
              { key: 'domain', label: 'Dominio', primary: true, render: h => <Link href={`/panel/web-cloud/alojamientos/${h.serviceId}/correo/`}>{h.domain ?? `Servicio n.º ${h.serviceId}`}</Link> },
              { key: 'plan', label: 'Plan', render: h => h.productName },
              { key: 'status', label: 'Estado', render: h => <StatusBadge status={h.status} /> },
              { key: 'go', label: 'Buzones', align: 'right', render: h => <Link href={`/panel/web-cloud/alojamientos/${h.serviceId}/correo/`} className={buttonClass('secondary', true)} aria-label={`Buzones de ${h.domain ?? h.serviceId}`}>Ver buzones</Link> },
            ]}
          />
        )}
      </Card>
    </div>
  );
}
