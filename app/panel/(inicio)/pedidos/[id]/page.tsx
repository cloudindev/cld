import type { Metadata } from 'next';
import Link from 'next/link';
import { ButtonLink, Card, DataTable, DefinitionList, OpenTicketButton, PageHeader, StatusBadge, uiStyles as s } from '@/components/panel/ui';
import { billingCycleLabel, formatDate, formatMoney } from '@/lib/panel/format';
import { requireOwnedOrder } from '@/server/cuenta/orders';
import { orNotFound } from '@/server/guards/ownership';
import { requirePanelContext } from '@/server/panel/context';

export const metadata: Metadata = { title: 'Pedido' };

// /panel/pedidos/<id>/ · detalle de un pedido. Guarda de propiedad propia del área (server/cuenta/orders.ts):
// un pedido de otro cliente da el 404 del panel. Área «cuenta».
export default async function OrderPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const ctx = await requirePanelContext('/panel/pedidos/');
  const o = await orNotFound(requireOwnedOrder(ctx, id));
  const name = o.orderNumber ? `Pedido n.º ${o.orderNumber}` : `Pedido #${o.orderId}`;
  return (
    <div className={s.stack}>
      <PageHeader
        eyebrow="Pedido"
        title={name}
        crumbs={[{ href: '/panel/', label: 'Inicio' }, { href: '/panel/pedidos/', label: 'Pedidos' }, { label: name }]}
        actions={
          <>
            {o.invoiceId && <ButtonLink href={`/panel/facturas/${o.invoiceId}/`} variant="secondary">Ver la factura</ButtonLink>}
            <OpenTicketButton label="Consultar este pedido" variant="ghost" department="facturacion" subject={name} />
          </>
        }
      />
      <div className={`${s.grid} ${s.grid2}`}>
        <Card title="Contenido" flush>
          <DataTable
            caption="Líneas del pedido"
            rows={o.lines}
            rowKey={l => `${l.type}-${l.relId ?? l.product}`}
            columns={[
              { key: 'p', label: 'Producto', primary: true, render: l => <>{l.product}{l.domain && <div className={s.muted} style={{ fontSize: 12, fontWeight: 400 }}>{l.domain}</div>}</> },
              { key: 'c', label: 'Ciclo', render: l => billingCycleLabel(l.billingCycle) },
              { key: 's', label: 'Estado', render: l => (l.status ? <StatusBadge status={l.status} /> : '—') },
              { key: 'a', label: 'Importe', align: 'right', render: l => formatMoney(l.amountCents) },
            ]}
          />
        </Card>
        <Card title="Datos">
          <DefinitionList
            items={[
              { label: 'Fecha', value: formatDate(o.date) },
              { label: 'Estado', value: <StatusBadge status={o.status} /> },
              { label: 'Pago', value: <StatusBadge status={o.paymentStatus ?? '—'} /> },
              { label: 'Importe', value: formatMoney(o.amountCents) },
              { label: 'Factura', value: o.invoiceId ? <Link href={`/panel/facturas/${o.invoiceId}/`}>#{o.invoiceId}</Link> : '—' },
            ]}
          />
        </Card>
      </div>
    </div>
  );
}
