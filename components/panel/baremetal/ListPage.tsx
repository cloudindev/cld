// Listas del área «baremetal»: VPS, dedicados, licencias, IP y «Otros». Componentes de servidor.
import Link from 'next/link';
import { Briefcase, KeyRound, Network, Server, ServerCog } from 'lucide-react';
import { Card, DataTable, EmptyState, ErrorState, Notice, OpenTicketButton, PageHeader, StatusBadge, uiStyles as ui, type Column } from '@/components/panel/ui';
import { billingCycleLabel, daysUntil, formatDate, formatMoney, relativeDays } from '@/lib/panel/format';
import { bareMetalAddonServices, block, servicesForRoute } from '@/server/baremetal/data';
import { detailHref, OTHER_SECTION_LABEL, OTHER_SECTION_ORDER, ROUTES, type ServiceRoute } from '@/server/baremetal/sections';
import { requirePanelContext } from '@/server/panel/context';
import type { ClassifiedService } from '@/server/panel/services';
import s from './baremetal.module.css';
import { ticketLink } from '@/components/panel/soporte/ticket-link';

const INTRO: Record<ServiceRoute, string> = {
  vps: 'Tus servidores virtuales: estado, IP, recursos y vencimiento. Entra en cada uno para gestionarlo, cambiar de plan o cancelarlo.',
  dedicados: 'Tus servidores dedicados: estado, IP y vencimiento.',
  licencias: 'Licencias de servidor (Plesk, cPanel, CloudLinux…) y el servidor al que van asociadas.',
  ip: 'Direcciones IP adicionales y el servidor al que están asignadas.',
  otros: 'Servicios de agencia (SEO, Ads, redes sociales, diseño web, Kit Digital) y productos sin gestión automática.',
};

const EMPTY: Record<ServiceRoute, { title: string; text: string; icon: React.ReactNode; shop?: { href: string; label: string } }> = {
  vps: { title: 'No tienes ningún VPS', text: 'Un VPS te da un servidor propio con recursos garantizados.', icon: <Server size={26} />, shop: { href: '/cloud/', label: 'Ver servidores cloud' } },
  dedicados: { title: 'No tienes servidores dedicados', text: 'Si necesitas una máquina entera para ti, te preparamos un presupuesto.', icon: <ServerCog size={26} /> },
  licencias: { title: 'No tienes licencias de servidor', text: 'Las licencias de Plesk, cPanel o CloudLinux que contrates aparecerán aquí.', icon: <KeyRound size={26} /> },
  ip: { title: 'No tienes IP adicionales', text: 'Puedes pedir IP adicionales para tus servidores.', icon: <Network size={26} /> },
  otros: { title: 'No tienes otros servicios', text: 'Aquí verás los servicios de agencia y productos sin gestión automática que contrates.', icon: <Briefcase size={26} /> },
};

function nameCell(route: ServiceRoute, svc: ClassifiedService) {
  return (
    <>
      <Link href={detailHref(route, svc.serviceId)}>{svc.domain && route !== 'otros' && route !== 'licencias' ? svc.domain : svc.productName}</Link>
      <span className={s.sub}>{svc.domain && route !== 'otros' && route !== 'licencias' ? svc.productName : (svc.domain ?? svc.groupName)}</span>
    </>
  );
}

function dueCell(svc: ClassifiedService) {
  if (!svc.nextDueDate || svc.status === 'Cancelled' || svc.status === 'Terminated') return '—';
  const d = daysUntil(svc.nextDueDate);
  return (
    <span className={s.nowrap} style={d !== null && d < 0 ? { color: 'var(--p-danger)' } : undefined}>
      {formatDate(svc.nextDueDate)}
      <span className={s.sub}>{relativeDays(d)}</span>
    </span>
  );
}

function priceCell(svc: ClassifiedService) {
  return (
    <span className={s.nowrap}>
      {formatMoney(svc.recurringCents)}
      <span className={s.sub}>{billingCycleLabel(svc.billingCycle)}</span>
    </span>
  );
}

/** Estados que se listan arriba; el resto (cancelado, terminado, completado…) va en «anteriores». */
const CURRENT = new Set(['Active', 'Suspended', 'Pending']);

function ipOf(svc: ClassifiedService): string {
  return svc.dedicatedIp ?? svc.assignedIps[0] ?? svc.serverIp ?? '—';
}

function columnsFor(route: ServiceRoute): Column<ClassifiedService>[] {
  const name: Column<ClassifiedService> = { key: 'name', label: route === 'ip' ? 'IP' : 'Servicio', primary: true, render: svc => (route === 'ip' ? <><Link href={detailHref(route, svc.serviceId)} className={s.mono}>{ipOf(svc)}</Link><span className={s.sub}>{svc.productName}</span></> : nameCell(route, svc)) };
  const status: Column<ClassifiedService> = { key: 'status', label: 'Estado', render: svc => <StatusBadge status={svc.status} /> };
  const due: Column<ClassifiedService> = { key: 'due', label: 'Vence', nowrap: true, render: dueCell };
  const price: Column<ClassifiedService> = { key: 'price', label: 'Importe', align: 'right', render: priceCell };
  switch (route) {
    case 'vps':
    case 'dedicados':
      return [name, { key: 'ip', label: 'IP', render: svc => <span className={s.mono}>{ipOf(svc)}</span> }, status, due, price];
    case 'licencias':
      return [name, { key: 'server', label: 'Servidor', render: svc => svc.domain ?? '—' }, status, due, price];
    case 'ip':
      return [name, { key: 'server', label: 'Servidor', render: svc => svc.domain ?? 'Sin asignar' }, status, due, price];
    case 'otros':
      return [
        name,
        status,
        due,
        price,
        { key: 'actions', label: 'Acciones', render: svc => <span className={s.nowrap}><Link href="/panel/facturas/">Facturas</Link> · <Link href={ticketLink({ serviceId: svc.serviceId, department: 'comercial' })}>Ticket</Link></span> },
      ];
  }
}

export async function ServiceListPage({ route }: { route: ServiceRoute }) {
  const info = ROUTES[route];
  const ctx = await requirePanelContext(info.base);
  const [list, addons] = await Promise.all([
    block(() => servicesForRoute(ctx.clientId, route)),
    route === 'vps' ? block(() => bareMetalAddonServices(ctx.clientId)) : Promise.resolve(null),
  ]);
  const empty = EMPTY[route];

  const header = (
    <PageHeader
      eyebrow={info.universeLabel}
      title={info.title}
      description={INTRO[route]}
      crumbs={[{ href: info.universeHref, label: info.universeLabel }, { label: info.title }]}
      actions={<OpenTicketButton label={route === 'otros' ? 'Pedir un servicio' : 'Pedir presupuesto'} department="comercial" subject={`Presupuesto: ${info.title}`} />}
    />
  );

  if (!list.ok) {
    return (
      <>
        {header}
        <Card><ErrorState message={list.message} /></Card>
      </>
    );
  }

  // Lo dado de baja, cancelado o terminado va aparte y plegado: en el WHMCS real hay clientes con decenas.
  const current = list.data.filter(x => CURRENT.has(x.status));
  const past = list.data.filter(x => !CURRENT.has(x.status));
  const pastCard = past.length > 0 && (
    <Card title={`Dados de baja o finalizados (${past.length})`} flush>
      <details className={s.pastDetails}>
        <summary className={s.pastSummary}>Ver los servicios anteriores</summary>
        <DataTable caption="Servicios dados de baja o finalizados" rows={past} rowKey={x => x.serviceId} columns={columnsFor(route)} />
      </details>
    </Card>
  );

  if (route === 'otros') {
    const groups = OTHER_SECTION_ORDER.map(section => ({ section, rows: current.filter(x => x.classification.section === section) })).filter(g => g.rows.length > 0);
    return (
      <div className={ui.stack}>
        {header}
        {groups.length === 0 ? (
          <Card><EmptyState icon={empty.icon} title={past.length > 0 ? 'No tienes servicios activos aquí' : empty.title} text={empty.text} /></Card>
        ) : (
          groups.map(g => (
            <Card key={g.section} title={OTHER_SECTION_LABEL[g.section] ?? 'Servicios'} flush>
              <DataTable caption={OTHER_SECTION_LABEL[g.section] ?? 'Servicios'} rows={g.rows} rowKey={x => x.serviceId} columns={columnsFor(route)} />
            </Card>
          ))
        )}
        {pastCard}
      </div>
    );
  }

  return (
    <div className={ui.stack}>
      {header}
      <Card title={`${info.title} (${current.length})`} flush>
        {current.length === 0 ? (
          <EmptyState icon={empty.icon} title={past.length > 0 ? 'No tienes ninguno activo' : empty.title} text={empty.text} action={empty.shop ? <a href={empty.shop.href}>{empty.shop.label}</a> : undefined} />
        ) : (
          <DataTable caption={info.title} rows={current} rowKey={x => x.serviceId} columns={columnsFor(route)} />
        )}
      </Card>
      {pastCard}
      {addons && addons.ok && addons.data.length > 0 && (
        <Card title="Complementos de Bare Metal" flush>
          <DataTable caption="Complementos de Bare Metal" rows={addons.data} rowKey={x => x.serviceId} columns={[{ key: 'name', label: 'Complemento', primary: true, render: x => nameCell('vps', x) }, { key: 'status', label: 'Estado', render: x => <StatusBadge status={x.status} /> }, { key: 'due', label: 'Vence', nowrap: true, render: dueCell }, { key: 'price', label: 'Importe', align: 'right', render: priceCell }]} />
        </Card>
      )}
      {route === 'vps' && list.data.some(x => x.classification.managedBy === 'plesk') && (
        <Notice tone="info" title="VPS con Plesk">
          Los VPS con Plesk los administra Cloudin. Cualquier cambio en el servidor (extensiones, versiones de PHP, cortafuegos…) pídelo desde la ficha del VPS y lo hacemos por ti.
        </Notice>
      )}
    </div>
  );
}
