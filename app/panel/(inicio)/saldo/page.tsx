import type { Metadata } from 'next';
import { FlashNotice } from '@/components/panel/cuenta/flash';
import Link from 'next/link';
import { Wallet } from 'lucide-react';
import { Card, DataTable, EmptyState, ErrorState, Notice, PageHeader, uiStyles as s } from '@/components/panel/ui';
import c from '@/components/panel/cuenta/cuenta.module.css';
import { formatDate, formatMoney } from '@/lib/panel/format';
import { requirePanelContext } from '@/server/panel/context';
import { billing } from '@/server/providers';
import { customerMessageOf, isProviderError } from '@/server/providers/errors';
import type { CreditEntry, Transaction } from '@/server/providers/billing/types';

export const metadata: Metadata = { title: 'Saldo' };

type Block<T> = { ok: true; data: T } | { ok: false; message: string; unavailable: boolean };

async function block<T>(p: Promise<T>): Promise<Block<T>> {
  try {
    return { ok: true, data: await p };
  } catch (error) {
    return { ok: false, message: customerMessageOf(error), unavailable: isProviderError(error) && (error.kind === 'permission_denied' || error.kind === 'not_configured') };
  }
}

const GATEWAY: Record<string, string> = { stripe: 'Tarjeta', banktransfer: 'Transferencia', directdebit: 'Domiciliación', credit: 'Saldo' };

// /panel/saldo/ · saldo a favor (GetClientsDetails), sus movimientos (GetCredits) y los pagos y devoluciones
// (GetTransactions). Cada bloque carga por separado. Área «cuenta».
export default async function CreditPage() {
  const ctx = await requirePanelContext('/panel/saldo/');
  const b = billing();
  const [client, credits, transactions] = await Promise.all([block(b.getClientDetails(ctx.clientId)), block(b.listCredits(ctx.clientId)), block(b.listTransactions(ctx.clientId))]);
  const cur = client.ok ? client.data.currencyCode : 'EUR';
  const unavailable = (bl: Block<unknown>) => (!bl.ok && bl.unavailable ? <EmptyState title="Todavía no disponible en el panel" text={bl.message} /> : !bl.ok ? <ErrorState message={bl.message} /> : null);
  return (
    <div className={s.stack}>
      <PageHeader title="Saldo" description="Tu saldo a favor se aplica a tus facturas. Aquí ves de dónde sale y todos tus pagos." crumbs={[{ href: '/panel/', label: 'Inicio' }, { label: 'Saldo' }]} />
      <FlashNotice />
      <div className={`${s.grid} ${s.grid2}`}>
        <Card title="Saldo a favor">
          {client.ok ? (
            <div className={c.section}>
              <span className={c.balance} data-testid="credit-balance">{formatMoney(client.data.creditCents, cur)}</span>
              <p className={s.muted} style={{ margin: 0 }}>
                {client.data.creditCents > 0 ? <>Puedes aplicarlo desde cualquier <Link href="/panel/facturas/?estado=pendientes">factura pendiente</Link>.</> : 'No tienes saldo a favor ahora mismo.'}
              </p>
            </div>
          ) : (
            <ErrorState message={client.message} />
          )}
        </Card>
        <Card title="¿Cómo se consigue saldo?">
          <p className={s.muted} style={{ marginTop: 0 }}>Por abonos (una incidencia, un servicio cancelado a mitad de periodo) o por pagos que superan el importe de una factura.</p>
          <Notice tone="info">¿Quieres añadir saldo por adelantado? Abre un ticket a Facturación y te preparamos la factura.</Notice>
        </Card>
      </div>
      <Card title="Movimientos del saldo" flush>
        {!credits.ok ? (
          unavailable(credits)
        ) : credits.data.length === 0 ? (
          <EmptyState icon={<Wallet size={26} />} title="Sin movimientos" text="Aquí verás cada abono a tu saldo." />
        ) : (
          <DataTable<CreditEntry>
            caption="Movimientos del saldo"
            rows={credits.data}
            rowKey={x => x.creditId}
            columns={[
              { key: 'd', label: 'Fecha', nowrap: true, primary: true, render: x => formatDate(x.date) },
              { key: 'c', label: 'Concepto', render: x => <>{x.description}{x.relInvoiceId && <> · <Link href={`/panel/facturas/${x.relInvoiceId}/`}>factura</Link></>}</> },
              { key: 'a', label: 'Importe', align: 'right', render: x => <span className={c.amount} style={{ color: x.amountCents < 0 ? 'var(--p-danger)' : 'var(--p-success)' }}>{formatMoney(x.amountCents, cur)}</span> },
            ]}
          />
        )}
      </Card>
      <Card title="Pagos y devoluciones" flush>
        {!transactions.ok ? (
          unavailable(transactions)
        ) : transactions.data.length === 0 ? (
          <EmptyState title="Sin pagos todavía" />
        ) : (
          <DataTable<Transaction>
            caption="Pagos y devoluciones"
            rows={[...transactions.data].sort((a, b2) => (b2.date ?? '').localeCompare(a.date ?? ''))}
            rowKey={t => t.id}
            columns={[
              { key: 'd', label: 'Fecha', nowrap: true, primary: true, render: t => formatDate(t.date) },
              { key: 'c', label: 'Concepto', render: t => (t.invoiceId ? <Link href={`/panel/facturas/${t.invoiceId}/`}>{t.description}</Link> : t.description) },
              { key: 'g', label: 'Forma', render: t => GATEWAY[t.gateway ?? ''] ?? t.gateway ?? '—' },
              { key: 'a', label: 'Importe', align: 'right', render: t => <span className={c.amount}>{t.amountOutCents > 0 ? `−${formatMoney(t.amountOutCents, cur)}` : formatMoney(t.amountInCents, cur)}</span> },
            ]}
          />
        )}
      </Card>
    </div>
  );
}
