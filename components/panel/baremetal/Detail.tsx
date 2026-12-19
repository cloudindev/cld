// Fichas de servicio del área «baremetal» (VPS, dedicados, licencias, IP y Otros). Componentes de servidor.
// Cada pestaña es una ruta propia que vuelve a pasar el guarda (`ownedServiceFor`): el layout no protege
// a la página, y React `cache` hace que la lectura de WHMCS sea una sola por petición.
import { Suspense } from 'react';
import Link from 'next/link';
import { Receipt } from 'lucide-react';
import { ButtonLink, Card, DataTable, DefinitionList, EmptyState, ErrorState, Notice, OpenTicketButton, PageHeader, Skeleton, StatusBadge, uiStyles as ui, WritesDisabledNotice, buttonClass } from '@/components/panel/ui';
import { TabNav } from '@/components/panel/ui/TabNav';
import { billingCycleLabel, daysUntil, formatDate, formatMoney, relativeDays } from '@/lib/panel/format';
import { invoiceDisplayStatus } from '@/lib/panel/status';
import { isRecentlyAuthenticated } from '@/server/auth/reauth-core';
import { randomToken } from '@/server/crypto';
import { addonsOf, billingWritesEnabled, imagesOf, infraStateOf, invoicesOf, ownedServiceFor, pendingCancellationOf, upgradeOptionsOf } from '@/server/baremetal/data';
import { CANCELLATION_TYPE_LABEL, cancellationEligibility, manualTasks } from '@/server/baremetal/rules';
import { detailHref, ROUTES, type ServiceRoute } from '@/server/baremetal/sections';
import { extractSpecs, formatMb } from '@/server/baremetal/specs';
import { defaultGateway, GATEWAY_LABEL, UPGRADE_GATEWAYS, upgradeEligibility } from '@/server/baremetal/upgrade';
import { SECTION_LABEL } from '@/server/panel/classify';
import type { ClassifiedService } from '@/server/panel/services';
import type { InfraServer } from '@/server/providers/infra/types';
import { CancelForm } from './CancelForm';
import { InfraControls } from './InfraControls';
import { UpgradeForm } from './UpgradeForm';
import s from './baremetal.module.css';
import { ticketLink } from '@/components/panel/soporte/ticket-link';

type Params = Promise<{ id: string }>;

function displayName(route: ServiceRoute, svc: ClassifiedService): string {
  if (route === 'ip') return svc.dedicatedIp ?? svc.productName;
  if (route === 'otros' || route === 'licencias') return svc.productName;
  return svc.domain ?? svc.productName;
}

function tabsFor(route: ServiceRoute, id: number) {
  const tabs = [{ href: detailHref(route, id), label: 'Resumen', exact: true }];
  if (ROUTES[route].infraKind) tabs.push({ href: detailHref(route, id, 'gestion'), label: 'Gestión', exact: false });
  if (route !== 'ip') tabs.push({ href: detailHref(route, id, 'plan'), label: 'Cambiar de plan', exact: false });
  tabs.push({ href: detailHref(route, id, 'cancelar'), label: 'Cancelar', exact: false });
  return tabs;
}

// ─── marco (layout de la ficha) ─────────────────────────────────────────────

export async function ServiceFrame({ route, params, children }: { route: ServiceRoute; params: Params; children: React.ReactNode }) {
  const { id } = await params;
  const { service } = await ownedServiceFor(route, id);
  const info = ROUTES[route];
  const name = displayName(route, service);
  return (
    <div className={ui.stack}>
      <div>
        <PageHeader
          eyebrow={SECTION_LABEL[service.classification.section]}
          title={name}
          crumbs={[{ href: info.universeHref, label: info.universeLabel }, { href: info.base, label: info.title }, { label: name }]}
          actions={<OpenTicketButton serviceId={service.serviceId} subject={`Consulta · ${name}`} label="Abrir ticket" />}
        />
        <div className={s.frameHead} style={{ marginTop: -12, marginBottom: 16 }}>
          <StatusBadge status={service.status} />
          <span className={s.frameMeta}>{name === service.productName ? service.groupName : service.productName} · n.º {service.serviceId}</span>
        </div>
        {service.status === 'Suspended' && (
          <Notice tone="danger" title="Servicio suspendido">
            {service.suspensionReason ? `Motivo: ${service.suspensionReason}. ` : ''}Si tienes una factura pendiente, al pagarla se reactiva. <Link href="/panel/facturas/">Ver facturas</Link>
          </Notice>
        )}
        <TabNav tabs={tabsFor(route, service.serviceId)} label="Secciones del servicio" />
      </div>
      {children}
    </div>
  );
}

// ─── piezas ─────────────────────────────────────────────────────────────────

function SpecTiles({ items }: { items: { label: string; value: string | null }[] }) {
  const shown = items.filter((i): i is { label: string; value: string } => !!i.value);
  if (shown.length === 0) return <p className={ui.muted}>Las características de este servicio están en la descripción de tu plan. Si necesitas el detalle, abre un ticket.</p>;
  return (
    <div className={s.specs}>
      {shown.map(i => (
        <div key={i.label} className={s.spec}>
          <span className={s.specLabel}>{i.label}</span>
          <span className={s.specValue}>{i.value}</span>
        </div>
      ))}
    </div>
  );
}

function ManualTasksCard({ route, service, withInfra = [], title = '¿Necesitas algo más?' }: { route: ServiceRoute; service: ClassifiedService; withInfra?: InfraServer['capabilities']; title?: string }) {
  const tasks = manualTasks(route, displayName(route, service), withInfra);
  return (
    <Card title={title}>
      <p className={ui.muted} style={{ marginBottom: 14 }}>Estas gestiones aún no tienen botón en el panel: ábrenos un ticket con el servicio ya elegido y las hacemos nosotros.</p>
      <ul className={s.tasks}>
        {tasks.map(t => (
          <li key={t.title} className={s.task}>
            <p className={s.taskTitle}>{t.title}</p>
            <p className={s.taskText}>{t.description}</p>
            <Link className={buttonClass('secondary', true)} href={ticketLink({ serviceId: service.serviceId, subject: t.subject, department: t.department })}>Abrir ticket</Link>
          </li>
        ))}
      </ul>
    </Card>
  );
}

async function AddonsCard({ clientId, service }: { clientId: number; service: ClassifiedService }) {
  const addons = await addonsOf(clientId, service);
  return (
    <Card title="Complementos" flush>
      {!addons.ok ? (
        <ErrorState title="No hemos podido cargar los complementos" message={addons.message} />
      ) : addons.data.length === 0 ? (
        <EmptyState title="Sin complementos" text="Copias de seguridad, snapshots o más disco: pídelos por ticket y te pasamos el precio." />
      ) : (
        <DataTable
          caption="Complementos del servicio"
          rows={addons.data}
          rowKey={a => a.addonId}
          columns={[
            { key: 'name', label: 'Complemento', primary: true, render: a => a.name },
            { key: 'status', label: 'Estado', render: a => <StatusBadge status={a.status} /> },
            { key: 'due', label: 'Vence', nowrap: true, render: a => formatDate(a.nextDueDate) },
            { key: 'price', label: 'Importe', align: 'right', render: a => <span className={s.nowrap}>{formatMoney(a.recurringCents)}<span className={s.sub}>{billingCycleLabel(a.billingCycle)}</span></span> },
          ]}
        />
      )}
    </Card>
  );
}

async function InvoicesCard({ clientId, service }: { clientId: number; service: ClassifiedService }) {
  const addons = await addonsOf(clientId, service);
  const invoices = await invoicesOf(clientId, service.serviceId, addons.ok ? addons.data.map(a => a.addonId) : []);
  const today = new Date().toISOString().slice(0, 10);
  return (
    <Card title="Facturas de este servicio" actions={<Link href="/panel/facturas/">Ver todas</Link>} flush>
      {!invoices.ok ? (
        <ErrorState message={invoices.message} />
      ) : invoices.data.length === 0 ? (
        <EmptyState icon={<Receipt size={26} />} title="Sin facturas recientes de este servicio" text="Mira todas tus facturas en Inicio → Facturas." />
      ) : (
        <DataTable
          caption="Facturas recientes del servicio"
          rows={invoices.data}
          rowKey={i => i.invoiceId}
          columns={[
            { key: 'n', label: 'Factura', nowrap: true, primary: true, render: i => <Link href={`/panel/facturas/${i.invoiceId}/`}>{i.invoiceNumber ?? `#${i.invoiceId}`}</Link> },
            { key: 'date', label: 'Fecha', nowrap: true, render: i => formatDate(i.date) },
            { key: 'st', label: 'Estado', render: i => <StatusBadge status={invoiceDisplayStatus(i.status, i.dueDate, today)} /> },
            { key: 'total', label: 'Total', align: 'right', render: i => formatMoney(i.totalCents, i.currencyCode ?? 'EUR') },
          ]}
        />
      )}
    </Card>
  );
}

function CardSkeleton({ title }: { title: string }) {
  return <Card title={title}><Skeleton lines={3} /></Card>;
}

// ─── Resumen ────────────────────────────────────────────────────────────────

export async function OverviewTab({ route, params }: { route: ServiceRoute; params: Params }) {
  const { id } = await params;
  const { ctx, service } = await ownedServiceFor(route, id);
  const specs = extractSpecs(service);
  const infraKind = ROUTES[route].infraKind;
  const infraState = infraKind ? await infraStateOf(service, route as 'vps' | 'dedicados') : null;
  const server = infraState?.ok ? infraState.data.server : null;
  const due = daysUntil(service.nextDueDate);
  const ips = [...new Set([service.dedicatedIp, ...service.assignedIps, ...(server?.ipv4 ?? []), ...(server?.ipv6 ?? [])].filter((x): x is string => !!x))];

  const facts = [
    { label: 'Plan', value: service.productName },
    { label: 'Estado', value: <StatusBadge status={service.status} /> },
    ...(route !== 'otros' && route !== 'licencias' && service.domain ? [{ label: route === 'ip' ? 'Servidor' : 'Nombre', value: service.domain }] : []),
    ...(route === 'licencias' && service.domain ? [{ label: 'Servidor', value: service.domain }] : []),
    ...(route === 'otros' && service.domain ? [{ label: 'Para', value: service.domain }] : []),
    ...(ips.length > 0 ? [{ label: ips.length === 1 ? 'IP' : 'IP asignadas', value: <span className={s.mono}>{ips.join(', ')}</span> }] : []),
    { label: 'Alta', value: formatDate(service.registrationDate) },
    { label: 'Próximo vencimiento', value: service.nextDueDate && !['Cancelled', 'Terminated'].includes(service.status) ? `${formatDate(service.nextDueDate)} · ${relativeDays(due)}` : '—' },
    { label: 'Importe', value: `${formatMoney(service.recurringCents)} · ${billingCycleLabel(service.billingCycle)}` },
    { label: 'Forma de pago', value: service.paymentMethodName ?? service.paymentMethod ?? '—' },
  ];

  const specItems = infraKind
    ? [
        { label: 'CPU', value: server?.cpuCores ? `${server.cpuCores} vCPU` : specs.cpu },
        { label: 'Memoria', value: formatMb(server?.ramMb ?? null) ?? specs.ram },
        { label: 'Disco', value: server?.diskGb ? `${server.diskGb} GB` : specs.disk },
        { label: 'Sistema', value: server?.os ?? specs.os },
        { label: 'Ubicación', value: server?.location ?? specs.location },
        { label: 'Red', value: specs.bandwidth },
      ]
    : [];

  return (
    <div className={ui.stack}>
      {service.classification.managedBy === 'plesk' && infraKind && (
        <Notice tone="info" title="VPS con Plesk administrado por Cloudin">
          Nosotros nos encargamos del sistema y de Plesk. Para cualquier cambio en el servidor, abre un ticket desde la pestaña «Gestión» y lo hacemos por ti.
        </Notice>
      )}
      <div className={`${ui.grid} ${ui.grid2}`}>
        <Card title="Datos del servicio">
          <DefinitionList items={facts} />
        </Card>
        {infraKind ? (
          <Card title="Características" actions={server ? <Link href={detailHref(route, service.serviceId, 'gestion')}>Gestionar</Link> : undefined}>
            <SpecTiles items={specItems} />
          </Card>
        ) : (
          <Card title={route === 'otros' ? 'Detalles' : 'Características'}>
            {specs.other.length + [specs.cpu, specs.ram, specs.disk, specs.os, specs.location, specs.bandwidth].filter(Boolean).length === 0 ? (
              <p className={ui.muted}>{route === 'otros' ? 'Si quieres saber cómo va el trabajo o cambiar algo, abre un ticket y te respondemos.' : 'No hay más detalles guardados para este servicio.'}</p>
            ) : (
              <DefinitionList items={[...[['CPU', specs.cpu], ['Memoria', specs.ram], ['Disco', specs.disk], ['Sistema', specs.os], ['Ubicación', specs.location], ['Red', specs.bandwidth]].filter((p): p is [string, string] => !!p[1]).map(([label, value]) => ({ label, value })), ...specs.other]} />
            )}
          </Card>
        )}
      </div>
      {infraKind && specs.other.length > 0 && (
        <Card title="Más detalles">
          <DefinitionList items={specs.other} />
        </Card>
      )}
      {route !== 'otros' && (
        <Suspense fallback={<CardSkeleton title="Complementos" />}>
          <AddonsCard clientId={ctx.clientId} service={service} />
        </Suspense>
      )}
      <Suspense fallback={<CardSkeleton title="Facturas de este servicio" />}>
        <InvoicesCard clientId={ctx.clientId} service={service} />
      </Suspense>
      {!infraKind && <ManualTasksCard route={route} service={service} />}
      {infraKind && !server && (
        // Las gestiones por ticket están en la pestaña «Gestión»; aquí solo el acceso, para no repetirlas.
        <Card title="Gestión del servidor">
          <p className={ui.muted} style={{ margin: '0 0 14px' }}>Reiniciar, reinstalar, snapshots, DNS inverso, cortafuegos o más recursos: elige lo que necesitas y abrimos el ticket con el servidor ya indicado.</p>
          <ButtonLink href={detailHref(route, service.serviceId, 'gestion')} variant="secondary">Ver las gestiones</ButtonLink>
        </Card>
      )}
    </div>
  );
}

// ─── Gestión (VPS y dedicados) ──────────────────────────────────────────────

export async function ManageTab({ route, params }: { route: 'vps' | 'dedicados'; params: Params }) {
  const { id } = await params;
  const { service } = await ownedServiceFor(route, id);
  const state = await infraStateOf(service, route);
  if (!state.ok) {
    return (
      <div className={ui.stack}>
        <Card><ErrorState title="No hemos podido conectar con el servidor" message={state.message} action={<OpenTicketButton serviceId={service.serviceId} subject={`Gestión del servidor · ${displayName(route, service)}`} />} /></Card>
        <ManualTasksCard route={route} service={service} title="Gestión por ticket" />
      </div>
    );
  }
  const { server, snapshots, writeEnabled } = state.data;
  if (!server) {
    return (
      <div className={ui.stack}>
        <Notice tone="info" title="Este servidor se gestiona por ticket">
          {service.classification.managedBy === 'plesk'
            ? 'Este VPS lleva Plesk y lo administra Cloudin: no se gestiona desde aquí.'
            : 'Todavía no podemos encender, reiniciar o reinstalar este servidor desde el panel.'}{' '}
          Elige lo que necesitas y abriremos un ticket con el servidor ya indicado. Lo atendemos en horario de soporte.
        </Notice>
        <ManualTasksCard route={route} service={service} title="Gestión del servidor" />
      </div>
    );
  }
  const images = server.capabilities.includes('reinstall') ? await imagesOf(service, route) : null;
  return (
    <div className={ui.stack}>
      {service.status !== 'Active' && <Notice tone="warning" title="Acciones no disponibles">El servicio no está activo, así que no se puede gestionar ahora.</Notice>}
      <InfraControls
        serviceId={service.serviceId}
        route={route}
        server={{ powerState: server.powerState, os: server.os, capabilities: server.capabilities, maxSnapshots: server.maxSnapshots }}
        snapshots={snapshots}
        images={images && images.ok ? images.data : null}
        serviceStatus={service.status}
        writeEnabled={writeEnabled}
        token={randomToken(18)}
      />
      <ManualTasksCard route={route} service={service} withInfra={server.capabilities} />
    </div>
  );
}

// ─── Cambiar de plan ────────────────────────────────────────────────────────

export async function PlanTab({ route, params }: { route: ServiceRoute; params: Params }) {
  const { id } = await params;
  const { service } = await ownedServiceFor(route, id);
  const name = displayName(route, service);
  const eligibility = upgradeEligibility(service);
  const options = eligibility.ok ? await upgradeOptionsOf(service) : null;
  const writeEnabled = billingWritesEnabled();
  const quoteTicket = <OpenTicketButton serviceId={service.serviceId} subject={`Cambio de plan · ${name}`} department="comercial" label="Pedir un cambio por ticket" />;

  return (
    <div className={ui.stack}>
      <Card title="Plan actual">
        <DefinitionList items={[
          { label: 'Plan', value: service.productName },
          { label: 'Importe', value: `${formatMoney(service.recurringCents)} · ${billingCycleLabel(service.billingCycle)}` },
          { label: 'Próxima renovación', value: formatDate(service.nextDueDate) },
        ]} />
      </Card>
      <Card title="Cambiar a otro plan">
        {!eligibility.ok ? (
          <EmptyState title="No se puede cambiar el plan ahora" text={eligibility.reason} action={quoteTicket} />
        ) : !options || !options.ok ? (
          <ErrorState message={options && !options.ok ? options.message : undefined} action={quoteTicket} />
        ) : options.data.length === 0 ? (
          <EmptyState title="No hay otros planes de este servicio" text="Si necesitas más recursos o algo a medida, te preparamos un presupuesto." action={quoteTicket} />
        ) : (
          <>
            {!writeEnabled && <div style={{ marginBottom: 16 }}><WritesDisabledNotice what="Crear el pedido de cambio de plan" /></div>}
            <p className={ui.muted} style={{ marginBottom: 16 }}>Elige el plan y calcula el precio: nuestro sistema de facturación tiene en cuenta los días que quedan del periodo. Antes de confirmar verás el importe exacto; el cambio se aplica al pagar la factura.</p>
            <UpgradeForm
              serviceId={service.serviceId}
              route={route}
              cycleLabel={billingCycleLabel(service.billingCycle)}
              plans={options.data}
              gateways={UPGRADE_GATEWAYS.map(g => ({ value: g, label: GATEWAY_LABEL[g] }))}
              defaultGateway={defaultGateway(service.paymentMethod)}
              writeEnabled={writeEnabled}
              token={randomToken(18)}
            />
          </>
        )}
      </Card>
    </div>
  );
}

// ─── Cancelar ───────────────────────────────────────────────────────────────

export async function CancelTab({ route, params }: { route: ServiceRoute; params: Params }) {
  const { id } = await params;
  const { ctx, service } = await ownedServiceFor(route, id);
  const name = displayName(route, service);
  const pending = await pendingCancellationOf(ctx, service);
  const eligibility = cancellationEligibility(service, pending);
  const path = detailHref(route, service.serviceId, 'cancelar');
  const fresh = isRecentlyAuthenticated(ctx);
  const writeEnabled = billingWritesEnabled();

  return (
    <div className={ui.stack}>
      {pending ? (
        <Notice tone="info" title="Cancelación solicitada">
          Ya nos has pedido la cancelación de este servicio el {formatDate(pending.requestedAt)} ({CANCELLATION_TYPE_LABEL[pending.type].toLowerCase()}). La estamos tramitando. Si quieres anularla, <Link href={ticketLink({ serviceId: service.serviceId, subject: `Anular la cancelación · ${name}`, department: 'facturacion' })}>abre un ticket</Link>.
        </Notice>
      ) : !eligibility.ok ? (
        <Card><EmptyState title="No hace falta cancelar" text={eligibility.reason} /></Card>
      ) : (
        <Card title="Solicitar la cancelación">
          <p className={ui.muted} style={{ marginBottom: 16 }}>
            Si cancelas al final del periodo, el servicio sigue funcionando hasta el {formatDate(service.nextDueDate)} y no se genera la siguiente factura. Antes de cancelar, guarda una copia de tus datos: al darse de baja se borran.
          </p>
          {!writeEnabled && <div style={{ marginBottom: 16 }}><WritesDisabledNotice what="Solicitar la cancelación" /></div>}
          {!fresh ? (
            <Notice tone="warning" title="Confirma que eres tú">
              Por seguridad, antes de cancelar un servicio tienes que volver a escribir tu contraseña.{' '}
              <Link href={`/panel/confirmar/?next=${encodeURIComponent(path)}`}>Confirmar mi identidad</Link>
            </Notice>
          ) : (
            <CancelForm serviceId={service.serviceId} route={route} name={name} nextDueLabel={formatDate(service.nextDueDate)} token={randomToken(18)} />
          )}
        </Card>
      )}
    </div>
  );
}
