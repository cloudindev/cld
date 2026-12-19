// Cabecera de la ficha de un alojamiento o plan de correo (servidor). Solo datos de WHMCS: no llama a Plesk.
import { Mail } from 'lucide-react';
import { buttonClass, Notice, OpenTicketButton, PageHeader, StatusBadge } from '@/components/panel/ui';
import { billingCycleLabel, formatDate, formatMoney } from '@/lib/panel/format';
import type { HostingPage } from '@/server/webcloud/hosting';
import { ReadOnlyNotice, webcloudStyles as w } from './parts';

export function HostingHeader({ page }: { page: HostingPage }) {
  const { service, section } = page;
  const isMail = section === 'email';
  const listHref = isMail ? '/panel/web-cloud/correo/' : '/panel/web-cloud/alojamientos/';
  const domain = service.domain ?? `Servicio n.º ${service.serviceId}`;
  return (
    <>
      <PageHeader
        eyebrow={service.productName}
        title={domain}
        crumbs={[
          { href: '/panel/web-cloud/alojamientos/', label: 'Web Cloud' },
          { href: listHref, label: isMail ? 'Correo' : 'Alojamientos' },
          { label: domain },
        ]}
        description={
          <span className={w.headerMeta}>
            <StatusBadge status={service.status} />
            {service.serverHostname && <span>Servidor {service.serverHostname}</span>}
            {service.nextDueDate && <span>Renueva el {formatDate(service.nextDueDate)}</span>}
            {service.recurringCents > 0 && <span>{formatMoney(service.recurringCents)} · {billingCycleLabel(service.billingCycle)}</span>}
          </span>
        }
        actions={
          <>
            {page.ref && service.domain && (
              <a href={`https://webmail.${service.domain}`} className={buttonClass('secondary')} target="_blank" rel="noopener noreferrer">
                <Mail size={16} aria-hidden="true" /> Webmail<span className="sr-only"> (se abre en otra pestaña)</span>
              </a>
            )}
            <OpenTicketButton serviceId={service.serviceId} subject={`${isMail ? 'Correo' : 'Alojamiento'} ${domain}`} />
          </>
        }
      />
      <ReadOnlyNotice status={service.status} serviceId={service.serviceId} />
      {!page.ref && service.status === 'Active' && (
        <Notice tone="info" title="Este servicio no se gestiona desde el panel">
          No está asociado a un servidor que podamos manejar desde aquí. Para cualquier cambio, ábrenos un ticket y lo hacemos nosotros.
        </Notice>
      )}
    </>
  );
}
