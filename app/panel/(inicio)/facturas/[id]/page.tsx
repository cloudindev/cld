import type { Metadata } from 'next';
import { FlashNotice } from '@/components/panel/cuenta/flash';
import { notFound } from 'next/navigation';
import { FileDown } from 'lucide-react';
import { Card, DataTable, DefinitionList, EmptyState, Notice, OpenTicketButton, PageHeader, StatusBadge, buttonClass, uiStyles as s } from '@/components/panel/ui';
import { PayInvoice } from '@/components/panel/cuenta/PayInvoice';
import c from '@/components/panel/cuenta/cuenta.module.css';
import { formatDate, formatMoney } from '@/lib/panel/format';
import { invoiceDisplayStatus } from '@/lib/panel/status';
import { isOpenInvoice, isVisibleInvoice, paymentOptions } from '@/server/cuenta/invoices';
import { bankTransferDetails, cardMode, stripePublishableKey } from '@/server/cuenta/run';
import { orNotFound, requireOwnedInvoice } from '@/server/guards/ownership';
import { requirePanelContext } from '@/server/panel/context';
import { billing } from '@/server/providers';

export const metadata: Metadata = { title: 'Factura' };

const GATEWAY: Record<string, string> = { stripe: 'Tarjeta', banktransfer: 'Transferencia', directdebit: 'Domiciliación', credit: 'Saldo a favor' };
const AVISO: Record<string, string> = {
  'whmcs-no-disponible': 'El acceso al área de cliente desde el panel todavía no está activo. Paga con otra opción o abre un ticket.',
  demo: 'En la demo no se abre el área de cliente real.',
  limite: 'Demasiados intentos de pago seguidos. Espera unos minutos.',
};

// /panel/facturas/<id>/ · detalle y pago. Sesión → guarda de propiedad (una factura de otro cliente da el
// 404 del panel) → datos de WHMCS (GetInvoice). Área «cuenta».
export default async function InvoicePage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { id } = await params;
  const q = await searchParams;
  const ctx = await requirePanelContext('/panel/facturas/');
  const invoice = await orNotFound(requireOwnedInvoice(ctx, id));
  if (!isVisibleInvoice(invoice)) notFound();

  const today = new Date().toISOString().slice(0, 10);
  const cur = invoice.currencyCode ?? 'EUR';
  const number = invoice.invoiceNumber ?? `#${invoice.invoiceId}`;
  const open = isOpenInvoice(invoice) && invoice.balanceCents > 0;
  const b = billing();
  const [payMethods, gateways, credit] = open
    ? await Promise.all([
        b.listPayMethods(ctx.clientId).catch(() => []),
        b.listPaymentGateways().then(g => g.map(x => x.module)).catch(() => [] as string[]),
        b.getClientDetails(ctx.clientId).then(cl => cl.creditCents).catch(() => 0),
      ])
    : [[], [], 0];
  const options = paymentOptions(invoice, { creditCents: credit, payMethods, gateways, card: cardMode(), bankTransfer: bankTransferDetails() });
  const pi = typeof q.payment_intent === 'string' && /^pi_[A-Za-z0-9_]{6,120}$/.test(q.payment_intent) ? q.payment_intent : null;
  const aviso = typeof q.aviso === 'string' ? AVISO[q.aviso] : undefined;

  return (
    <div className={s.stack}>
      <PageHeader
        eyebrow="Factura"
        title={number}
        crumbs={[{ href: '/panel/', label: 'Inicio' }, { href: '/panel/facturas/', label: 'Facturas' }, { label: number }]}
        description={<>Emitida el {formatDate(invoice.date)} · <StatusBadge status={invoiceDisplayStatus(invoice.status, invoice.dueDate, today)} /></>}
        actions={
          <>
            <a href={`/panel/facturas/${invoice.invoiceId}/pdf/`} target="_blank" rel="noopener" className={buttonClass('secondary')}><FileDown size={16} aria-hidden="true" /> Descargar PDF</a>
            <OpenTicketButton label="Consultar esta factura" variant="ghost" department="facturacion" subject={`Factura ${number}`} />
          </>
        }
      />
      <FlashNotice />
      {aviso && <Notice tone="warning">{aviso}</Notice>}

      <div className={`${s.grid} ${s.grid2}`}>
        <div className={s.stack}>
          <Card title="Conceptos" flush>
            {invoice.lines.length === 0 ? (
              <EmptyState title="Esta factura no tiene conceptos" />
            ) : (
              <DataTable
                caption="Conceptos de la factura"
                rows={invoice.lines}
                rowKey={l => `${l.id ?? l.description}`}
                columns={[
                  { key: 'd', label: 'Concepto', primary: true, render: l => <span style={{ whiteSpace: 'pre-line', fontWeight: 400 }}>{l.description}</span> },
                  { key: 'a', label: 'Importe', align: 'right', render: l => formatMoney(l.amountCents, cur) },
                ]}
              />
            )}
            <dl className={c.totals} aria-label="Totales">
              <dt>Base imponible</dt><dd>{formatMoney(invoice.subtotalCents, cur)}</dd>
              <dt>Impuestos</dt><dd>{formatMoney(invoice.taxCents, cur)}</dd>
              {invoice.creditCents > 0 && (<><dt>Saldo aplicado</dt><dd>−{formatMoney(invoice.creditCents, cur)}</dd></>)}
              <dt className={c.totalsGrand}>Total</dt><dd className={c.totalsGrand}>{formatMoney(invoice.totalCents, cur)}</dd>
              <dt>Pendiente</dt><dd data-testid="invoice-balance"><strong>{formatMoney(invoice.balanceCents, cur)}</strong></dd>
            </dl>
          </Card>
          <Card title="Pagos recibidos" flush>
            {invoice.transactions.length === 0 ? (
              <EmptyState title="Sin pagos todavía" text={open ? 'Cuando pagues, el pago aparecerá aquí.' : undefined} />
            ) : (
              <DataTable
                caption="Pagos de la factura"
                rows={invoice.transactions}
                rowKey={t => t.transactionId}
                columns={[
                  { key: 'd', label: 'Fecha', nowrap: true, primary: true, render: t => formatDate(t.date) },
                  { key: 'g', label: 'Forma de pago', render: t => GATEWAY[t.gateway ?? ''] ?? t.gateway ?? '—' },
                  { key: 'a', label: 'Importe', align: 'right', render: t => formatMoney(t.amountCents, cur) },
                ]}
              />
            )}
          </Card>
        </div>
        <div className={s.stack}>
          {open ? (
            <Card title={`Pagar ${formatMoney(invoice.balanceCents, cur)}`}>
              <PayInvoice invoiceId={invoice.invoiceId} options={options} publishableKey={stripePublishableKey()} showWhmcsFallback={b.source === 'whmcs'} resumePaymentIntent={pi} />
            </Card>
          ) : (
            <Card title="Estado">
              <Notice tone={invoice.status === 'Paid' ? 'success' : 'neutral'} title={invoice.status === 'Paid' ? 'Factura pagada' : 'Nada pendiente'}>
                {invoice.datePaid ? `Pagada el ${formatDate(invoice.datePaid)}.` : 'Esta factura no tiene importe pendiente.'}
              </Notice>
            </Card>
          )}
          <Card title="Datos">
            <DefinitionList
              items={[
                { label: 'Número', value: number },
                { label: 'Fecha', value: formatDate(invoice.date) },
                { label: 'Vencimiento', value: formatDate(invoice.dueDate) },
                { label: 'Pagada', value: formatDate(invoice.datePaid) },
                { label: 'Forma de pago', value: GATEWAY[invoice.paymentMethod ?? ''] ?? invoice.paymentMethod ?? '—' },
              ]}
            />
          </Card>
        </div>
      </div>
    </div>
  );
}
