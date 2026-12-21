import type { Metadata } from 'next';
import { FlashNotice } from '@/components/panel/cuenta/flash';
import Link from 'next/link';
import { ShoppingCart } from 'lucide-react';
import { buttonClass, Card, DataTable, EmptyState, ErrorState, OpenTicketButton, PageHeader, StatusBadge, uiStyles as s } from '@/components/panel/ui';
import c from '@/components/panel/cuenta/cuenta.module.css';
import { formatDate, formatMoney } from '@/lib/panel/format';
import { isPendingOrder, ordersOf } from '@/server/cuenta/orders';
import { requirePanelContext } from '@/server/panel/context';
import { customerMessageOf, isProviderError } from '@/server/providers/errors';
import type { Order } from '@/server/providers/billing/types';

export const metadata: Metadata = { title: 'Pedidos' };

// /panel/pedidos/ · pedidos del cliente (WHMCS GetOrders). Área «cuenta».
export default async function OrdersPage() {
  const ctx = await requirePanelContext('/panel/pedidos/');
  const header = <PageHeader title="Pedidos" description="Lo que has pedido y aún no está activo, con su factura. Lo ya activo lo tienes en tus servicios." crumbs={[{ href: '/panel/', label: 'Inicio' }, { label: 'Pedidos' }]} actions={<a href="/hosting/" className={buttonClass('secondary')}>Contratar algo nuevo</a>} />;
  let orders: Order[];
  try {
    // Solo los pendientes: los activos ya son servicios (decisión del cliente, 2026-12-21).
    orders = (await ordersOf(ctx.clientId)).filter(isPendingOrder);
  } catch (error) {
    const unavailable = isProviderError(error) && (error.kind === 'permission_denied' || error.kind === 'not_configured');
    return (
      <>
        {header}
        <Card>
          {unavailable ? (
            <EmptyState icon={<ShoppingCart size={26} />} title="Los pedidos todavía no están disponibles en el panel" text={`${customerMessageOf(error)} Tus servicios y facturas sí lo están.`} action={<OpenTicketButton department="facturacion" subject="Consulta sobre un pedido" />} />
          ) : (
            <ErrorState message={customerMessageOf(error)} />
          )}
        </Card>
      </>
    );
  }
  return (
    <div className={s.stack}>
      {header}
      <FlashNotice />
      <Card flush>
        {orders.length === 0 ? (
          <EmptyState icon={<ShoppingCart size={26} />} title="No tienes pedidos pendientes" text="Cuando hagas un pedido lo verás aquí hasta que esté activo. Lo que ya está activo lo tienes en tus servicios." action={<a href="/comprar/">Contratar algo nuevo</a>} />
        ) : (
          <DataTable
            caption="Pedidos pendientes"
            rows={orders}
            rowKey={o => o.orderId}
            columns={[
              { key: 'n', label: 'Pedido', nowrap: true, primary: true, render: o => <Link href={`/panel/pedidos/${o.orderId}/`}>{o.orderNumber ? `N.º ${o.orderNumber}` : `#${o.orderId}`}</Link> },
              { key: 'date', label: 'Fecha', nowrap: true, render: o => formatDate(o.date) },
              { key: 'what', label: 'Contenido', render: o => <span className={c.subtle}>{o.lines.slice(0, 2).map(l => l.product).join(' · ') || '—'}{o.lines.length > 2 ? ` y ${o.lines.length - 2} más` : ''}</span> },
              { key: 'st', label: 'Estado', render: o => <StatusBadge status={o.status} /> },
              { key: 'pay', label: 'Pago', render: o => <StatusBadge status={o.paymentStatus ?? '—'} /> },
              { key: 'amount', label: 'Importe', align: 'right', render: o => <span className={c.amount}>{formatMoney(o.amountCents)}</span> },
            ]}
          />
        )}
      </Card>
    </div>
  );
}
