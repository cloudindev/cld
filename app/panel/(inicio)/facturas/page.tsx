import type { Metadata } from 'next';
import { FlashNotice } from '@/components/panel/cuenta/flash';
import Link from 'next/link';
import { FileDown, Receipt } from 'lucide-react';
import { Card, DataTable, EmptyState, ErrorState, PageHeader, Stat, StatusBadge, uiStyles as s } from '@/components/panel/ui';
import { InvoiceFilters, invoicesHref, Pager } from '@/components/panel/cuenta/InvoiceFilters';
import c from '@/components/panel/cuenta/cuenta.module.css';
import { formatDate, formatMoney } from '@/lib/panel/format';
import { invoiceDisplayStatus } from '@/lib/panel/status';
import { invoiceListView, isOpenInvoice } from '@/server/cuenta/invoices';
import { invoiceQuerySchema } from '@/server/cuenta/schemas';
import { requirePanelContext } from '@/server/panel/context';
import { billing } from '@/server/providers';
import { customerMessageOf } from '@/server/providers/errors';

export const metadata: Metadata = { title: 'Facturas' };

// /panel/facturas/ · facturas del cliente (WHMCS GetInvoices, hasta 250, las más recientes), con filtros por
// estado y año, paginadas. Lectura: funciona hoy con el WHMCS real. Área «cuenta».
export default async function InvoicesPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const ctx = await requirePanelContext('/panel/facturas/');
  const raw = await searchParams;
  const q = invoiceQuerySchema.parse({ estado: raw.estado, anio: raw.anio || undefined, p: raw.p ?? 1 });
  const header = <PageHeader title="Facturas" description="Todas tus facturas, con su PDF. Las pendientes puedes pagarlas desde aquí." crumbs={[{ href: '/panel/', label: 'Inicio' }, { label: 'Facturas' }]} />;
  let all;
  try {
    all = (await billing().listInvoices(ctx.clientId, { limit: 250 })).invoices;
  } catch (error) {
    return <>{header}<Card><ErrorState message={customerMessageOf(error)} /></Card></>;
  }
  const view = invoiceListView(all, q);
  const credit = await billing().getClientDetails(ctx.clientId).then(cl => cl.creditCents).catch(() => null);
  const today = new Date().toISOString().slice(0, 10);
  const openCount = all.filter(isOpenInvoice).length;
  const overdue = all.filter(i => invoiceDisplayStatus(i.status, i.dueDate, today) === 'Overdue').length;

  return (
    <div className={s.stack}>
      {header}
      <FlashNotice />
      <div className={`${s.grid} ${s.grid3}`}>
        <Stat label="Pendiente de pago" value={formatMoney(view.dueCents, view.currency)} hint={openCount === 0 ? 'Todo al día' : `${openCount} ${openCount === 1 ? 'factura' : 'facturas'}`} tone={overdue > 0 ? 'danger' : openCount > 0 ? 'warning' : 'success'} href={invoicesHref({ estado: 'pendientes' })} />
        <Stat label="Vencidas" value={overdue} hint={overdue > 0 ? 'Págalas para evitar la suspensión' : 'Ninguna'} tone={overdue > 0 ? 'danger' : undefined} />
        <Stat label="Saldo a favor" value={credit === null ? '—' : formatMoney(credit, view.currency)} hint="Puedes usarlo para pagar tus facturas" href="/panel/saldo/" />
      </div>
      <Card flush>
        <InvoiceFilters view={view} estado={q.estado} anio={q.anio} />
        {view.rows.length === 0 ? (
          <EmptyState icon={<Receipt size={26} />} title={all.length === 0 ? 'Todavía no tienes facturas' : 'No hay facturas con este filtro'} text={all.length === 0 ? 'Cuando contrates un servicio, sus facturas aparecerán aquí.' : <Link href="/panel/facturas/">Ver todas</Link>} />
        ) : (
          <DataTable
            caption="Facturas"
            rows={view.rows}
            rowKey={i => i.invoiceId}
            columns={[
              { key: 'n', label: 'Factura', nowrap: true, primary: true, render: i => <Link href={`/panel/facturas/${i.invoiceId}/`}>{i.invoiceNumber ?? `#${i.invoiceId}`}</Link> },
              { key: 'date', label: 'Fecha', nowrap: true, render: i => formatDate(i.date) },
              { key: 'due', label: 'Vence', nowrap: true, render: i => (isOpenInvoice(i) ? formatDate(i.dueDate) : '—') },
              { key: 'st', label: 'Estado', render: i => <StatusBadge status={invoiceDisplayStatus(i.status, i.dueDate, today)} /> },
              { key: 'total', label: 'Total', align: 'right', render: i => <span className={c.amount}>{formatMoney(i.totalCents, i.currencyCode ?? 'EUR')}</span> },
              { key: 'pdf', label: 'PDF', align: 'right', render: i => <a href={`/panel/facturas/${i.invoiceId}/pdf/`} target="_blank" rel="noopener" aria-label={`PDF de la factura ${i.invoiceNumber ?? i.invoiceId}`}><FileDown size={16} aria-hidden="true" /> PDF</a> },
            ]}
          />
        )}
        <Pager view={view} estado={q.estado} anio={q.anio} />
      </Card>
    </div>
  );
}
