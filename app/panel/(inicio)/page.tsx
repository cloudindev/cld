import type { Metadata } from 'next';
import Link from 'next/link';
import { CreditCard, Globe, LifeBuoy, ShoppingCart } from 'lucide-react';
import { buttonClass, ButtonLink, Card, DataTable, EmptyState, ErrorState, Notice, OpenTicketButton, PageHeader, Stat, StatusBadge, uiStyles as s } from '@/components/panel/ui';
import { daysUntil, formatDate, formatMoney, relativeDays } from '@/lib/panel/format';
import { invoiceDisplayStatus } from '@/lib/panel/status';
import { requirePanelContext } from '@/server/panel/context';
import { DAYS_AHEAD, loadSummary, universeHref, universeSections, type SectionLink } from '@/server/panel/summary';

export const metadata: Metadata = { title: 'Resumen' };

// /panel/ · Resumen: lo pendiente de pago, lo que vence pronto y un vistazo a todos los servicios.
// Datos reales de WHMCS (solo lectura) o del simulado. Propiedad del área «base».
export default async function PanelHome() {
  const ctx = await requirePanelContext('/panel/');
  const sum = await loadSummary(ctx.clientId);
  const firstName = sum.client.ok ? sum.client.data.firstName : (ctx.displayName ?? '');
  const today = new Date().toISOString().slice(0, 10);

  return (
    <div className={s.stack}>
      <PageHeader
        eyebrow="Resumen"
        title={firstName ? `Hola, ${firstName}` : 'Hola'}
        description={sum.client.ok && sum.client.data.companyName ? `${sum.client.data.companyName} · Cliente n.º ${ctx.clientId}` : `Cliente n.º ${ctx.clientId}`}
        actions={
          <>
            <ButtonLink href="/panel/dominios/registrar/" variant="secondary"><Globe size={16} aria-hidden="true" /> Registrar dominio</ButtonLink>
            <OpenTicketButton label="Abrir ticket" variant="primary" />
          </>
        }
      />

      {ctx.source === 'mock' && (
        <Notice tone="info" title="Modo demostración">
          Estás viendo datos ficticios del proveedor simulado. Nada de lo que hagas aquí llega a WHMCS, Plesk ni a los registradores.
        </Notice>
      )}

      <div className={`${s.grid} ${s.grid4}`}>
        {sum.invoices.ok ? (
          <Stat
            label="Pendiente de pago"
            value={formatMoney(sum.invoices.data.totalDueCents, sum.invoices.data.currency)}
            hint={sum.invoices.data.unpaid.length === 0 ? 'Todo al día' : `${sum.invoices.data.unpaid.length} ${sum.invoices.data.unpaid.length === 1 ? 'factura' : 'facturas'}`}
            href="/panel/facturas/"
            tone={sum.invoices.data.unpaid.some(i => invoiceDisplayStatus(i.status, i.dueDate, today) === 'Overdue') ? 'danger' : sum.invoices.data.unpaid.length > 0 ? 'warning' : 'success'}
          />
        ) : (
          <Stat label="Pendiente de pago" value="—" hint="No disponible" href="/panel/facturas/" />
        )}
        <Stat
          label="Pedidos pendientes"
          value={sum.orders.ok ? sum.orders.data.pending : '—'}
          hint={!sum.orders.ok ? 'No disponible' : sum.orders.data.pending === 0 ? 'Nada pendiente de activar' : `${formatMoney(sum.orders.data.totalCents)} en total`}
          href="/panel/pedidos/"
          tone={sum.orders.ok && sum.orders.data.pending > 0 ? 'warning' : undefined}
        />
        <Stat
          label="Servicios activos"
          value={sum.services.ok ? sum.services.data.active : '—'}
          hint={sum.services.ok && sum.services.data.suspended > 0 ? `${sum.services.data.suspended} suspendido${sum.services.data.suspended === 1 ? '' : 's'}` : 'Alojamientos, servidores y más'}
          tone={sum.services.ok && sum.services.data.suspended > 0 ? 'danger' : undefined}
        />
        <Stat
          label="Tickets abiertos"
          value={sum.tickets.ok ? sum.tickets.data.open + sum.tickets.data.answered + sum.tickets.data.customerReply : '—'}
          hint={sum.tickets.ok ? (sum.tickets.data.answered > 0 ? `${sum.tickets.data.answered} con respuesta nueva` : 'Soporte de lunes a viernes') : 'No disponible todavía'}
          href="/panel/soporte/"
        />
      </div>

      <div className={`${s.grid} ${s.grid2}`}>
        <Card title="Facturas pendientes" actions={<Link href="/panel/facturas/">Ver todas</Link>} flush>
          {!sum.invoices.ok ? (
            <ErrorState message={sum.invoices.message} />
          ) : sum.invoices.data.unpaid.length === 0 ? (
            <EmptyState icon={<CreditCard size={26} />} title="No tienes facturas pendientes" text="Cuando haya una nueva la verás aquí." />
          ) : (
            <DataTable
              caption="Facturas pendientes de pago"
              rows={sum.invoices.data.unpaid.slice(0, 5)}
              rowKey={i => i.invoiceId}
              columns={[
                { key: 'n', label: 'Factura', nowrap: true, primary: true, render: i => <Link href={`/panel/facturas/${i.invoiceId}/`}>{i.invoiceNumber ?? `#${i.invoiceId}`}</Link> },
                { key: 'due', label: 'Vence', nowrap: true, render: i => formatDate(i.dueDate) },
                { key: 'st', label: 'Estado', render: i => <StatusBadge status={invoiceDisplayStatus(i.status, i.dueDate, today)} /> },
                { key: 'total', label: 'Importe', align: 'right', render: i => formatMoney(i.balanceCents, i.currencyCode ?? 'EUR') },
              ]}
            />
          )}
        </Card>

        <Card title={`Próximos vencimientos (${DAYS_AHEAD} días)`} flush>
          {!sum.renewals.ok ? (
            <ErrorState message={sum.renewals.message} />
          ) : sum.renewals.data.length === 0 ? (
            <EmptyState title="Nada vence en los próximos dos meses" text="Te avisaremos con tiempo antes de cada renovación." />
          ) : (
            <DataTable
              caption="Servicios y dominios que vencen pronto"
              rows={sum.renewals.data.slice(0, 6)}
              rowKey={r => `${r.kind}-${r.id}`}
              columns={[
                { key: 'name', label: 'Servicio', primary: true, render: r => <><Link href={r.href}>{r.name}</Link><div className={s.muted} style={{ fontSize: 12, fontWeight: 400 }}>{r.detail}</div></> },
                { key: 'date', label: 'Vence', nowrap: true, render: r => { const d = daysUntil(r.date); return <span title={formatDate(r.date)} style={d !== null && d < 0 ? { color: 'var(--p-danger)' } : undefined}>{formatDate(r.date)} · {relativeDays(d)}</span>; } },
                { key: 'amount', label: 'Renovación', nowrap: true, align: 'right', render: r => formatMoney(r.amountCents) },
              ]}
            />
          )}
        </Card>
      </div>

      <Card title="Tus servicios">
        {!sum.services.ok ? (
          <ErrorState message={sum.services.message} />
        ) : (
          <>
            <div className={`${s.grid} ${s.grid4}`}>
              <Stat label="Bare Metal" value={sum.services.data.byUniverse['bare-metal']} hint="VPS, dedicados, licencias e IP" href={universeHref('bare-metal', sum.services.data.bySection)} />
              <Stat label="Web Cloud" value={sum.services.data.byUniverse['web-cloud']} hint="Alojamientos y correo" href={universeHref('web-cloud', sum.services.data.bySection)} />
              <Stat label="Dominios" value={sum.domains.ok ? sum.domains.data.total : '—'} hint={!sum.domains.ok ? 'Registrados con nosotros' : sum.domains.data.expiringSoon > 0 ? `${sum.domains.data.expiringSoon} vencen pronto` : `${sum.domains.data.active} activos`} href="/panel/dominios/" />
              <Stat label="Otros" value={sum.services.data.byUniverse.otros} hint="Servicios de agencia y más" href={universeHref('otros', sum.services.data.bySection)} />
            </div>
            <SectionLinks
              links={[
                ...universeSections(sum.services.data.bySection)['bare-metal'],
                ...universeSections(sum.services.data.bySection)['web-cloud'],
                { label: 'Dominios', href: '/panel/dominios/', count: sum.domains.ok ? sum.domains.data.total : 0 },
                ...universeSections(sum.services.data.bySection).otros,
              ]}
            />
          </>
        )}
      </Card>

      <div className={`${s.grid} ${s.grid3}`}>
        <Card title="Contratar">
          <p className={s.muted} style={{ marginBottom: 14 }}>Hosting, VPS y dominios con el mismo panel.</p>
          <a href="/comprar/" className={buttonClass('secondary')}><ShoppingCart size={16} aria-hidden="true" /> Contratar</a>
        </Card>
        <Card title="Datos de facturación">
          <p className={s.muted} style={{ marginBottom: 14 }}>Revisa la dirección y el NIF que salen en tus facturas.</p>
          <ButtonLink href="/panel/cuenta/" variant="secondary">Mi cuenta</ButtonLink>
        </Card>
        <Card title="Soporte">
          <p className={s.muted} style={{ marginBottom: 14 }}>Te respondemos de lunes a viernes, de 9 a 18 h.</p>
          <ButtonLink href="/panel/soporte/" variant="secondary"><LifeBuoy size={16} aria-hidden="true" /> Mis tickets</ButtonLink>
        </Card>
      </div>
    </div>
  );
}

/** Accesos directos a cada lista con su número (solo las que tienen algo). */
function SectionLinks({ links }: { links: SectionLink[] }) {
  const shown = links.filter(l => l.count > 0);
  if (shown.length === 0) return <p className={s.muted} style={{ marginTop: 14 }}>Todavía no tienes servicios. <a href="/comprar/">Contrata el primero</a>.</p>;
  return (
    <nav aria-label="Ir a mis servicios" style={{ marginTop: 14, display: 'flex', flexWrap: 'wrap', gap: '6px 16px' }}>
      {shown.map(l => (
        <Link key={l.href} href={l.href}>{l.label} ({l.count})</Link>
      ))}
    </nav>
  );
}
