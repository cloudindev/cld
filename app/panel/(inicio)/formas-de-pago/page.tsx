import type { Metadata } from 'next';
import { FlashNotice } from '@/components/panel/cuenta/flash';
import { CreditCard, Landmark } from 'lucide-react';
import { Badge, Card, EmptyState, ErrorState, Notice, OpenTicketButton, PageHeader, uiStyles as s } from '@/components/panel/ui';
import { ConfirmActionForm } from '@/components/panel/cuenta/ConfirmActionForm';
import { AddBankAccountForm, AddCardForm } from '@/components/panel/cuenta/PayMethodForms';
import c from '@/components/panel/cuenta/cuenta.module.css';
import { payMethodLabel } from '@/server/cuenta/invoices';
import { removePayMethodAction, setDefaultPayMethodAction } from '@/server/cuenta/actions/billing';
import { cardMode, stripePublishableKey } from '@/server/cuenta/run';
import { requirePanelContext } from '@/server/panel/context';
import { billing } from '@/server/providers';
import { customerMessageOf, isProviderError } from '@/server/providers/errors';
import type { PayMethod } from '@/server/providers/billing/types';

export const metadata: Metadata = { title: 'Formas de pago' };

const GATEWAY: Record<string, string> = { stripe: 'Stripe', directdebit: 'Domiciliación SEPA', banktransfer: 'Transferencia' };

// /panel/formas-de-pago/ · tarjetas (siempre tokenizadas con Stripe Elements: el número no pasa por Cloudin) y
// cuentas para domiciliación SEPA, guardadas en WHMCS (GetPayMethods / AddPayMethod / UpdatePayMethod /
// DeletePayMethod). Cambiar o borrar pide confirmar la identidad y queda auditado. Área «cuenta».
export default async function PayMethodsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const ctx = await requirePanelContext('/panel/formas-de-pago/');
  const q = await searchParams;
  const header = <PageHeader title="Formas de pago" description="Con qué pagas tus facturas y renovaciones. La predeterminada es la que usamos para cobrar automáticamente." crumbs={[{ href: '/panel/', label: 'Inicio' }, { label: 'Formas de pago' }]} />;
  const b = billing();
  let methods: PayMethod[];
  try {
    methods = await b.listPayMethods(ctx.clientId);
  } catch (error) {
    const unavailable = isProviderError(error) && (error.kind === 'permission_denied' || error.kind === 'not_configured');
    return (
      <>
        {header}
        <Card>
          {unavailable ? (
            <EmptyState icon={<CreditCard size={26} />} title="Las formas de pago todavía no están disponibles en el panel" text={customerMessageOf(error)} action={<OpenTicketButton department="facturacion" subject="Formas de pago" />} />
          ) : (
            <ErrorState message={customerMessageOf(error)} />
          )}
        </Card>
      </>
    );
  }
  const holder = (await b.getClientDetails(ctx.clientId).then(cl => cl.companyName || `${cl.firstName} ${cl.lastName}`.trim()).catch(() => '')) ?? '';
  const seti = typeof q.setup_intent === 'string' && /^seti_[A-Za-z0-9_]{6,120}$/.test(q.setup_intent) ? q.setup_intent : null;
  return (
    <div className={s.stack}>
      {header}
      <FlashNotice />
      {!b.writeEnabled && <Notice tone="warning" title="Todavía no se pueden hacer cambios desde el panel">Puedes ver tus formas de pago. Para añadir o quitar una ahora, abre un ticket a Facturación.</Notice>}
      <Card title="Tus formas de pago" flush>
        {methods.length === 0 ? (
          <EmptyState icon={<CreditCard size={26} />} title="No tienes formas de pago guardadas" text="Añade una tarjeta o una cuenta para que tus renovaciones se cobren solas." />
        ) : (
          <ul className={c.methods} aria-label="Formas de pago guardadas">
            {methods.map(m => {
              const bank = m.type === 'bank_account' || m.type === 'remote_bank';
              return (
                <li key={m.payMethodId} className={c.method} data-testid="paymethod-row">
                  <div className={c.methodMain}>
                    <span className={c.methodIcon} aria-hidden="true">{bank ? <Landmark size={20} /> : <CreditCard size={20} />}</span>
                    <div style={{ minWidth: 0 }}>
                      <p className={c.methodName}>{payMethodLabel(m)} {m.isDefault && <Badge tone="success">Predeterminada</Badge>}</p>
                      <p className={c.methodMeta}>{m.description}{m.gateway ? ` · ${GATEWAY[m.gateway] ?? m.gateway}` : ''}</p>
                    </div>
                  </div>
                  <div className={c.methodActions}>
                    {!m.isDefault && <ConfirmActionForm action={setDefaultPayMethodAction} fields={{ payMethodId: String(m.payMethodId) }} label="Hacer predeterminada" confirmText="" variant="secondary" needsConfirm={false} />}
                    <ConfirmActionForm action={removePayMethodAction} fields={{ payMethodId: String(m.payMethodId) }} label="Eliminar" confirmText={m.isDefault ? '¿Eliminarla? Es la predeterminada: tus renovaciones dejarán de cobrarse solas.' : '¿Seguro que quieres eliminarla?'} confirmLabel="Sí, eliminar" variant="ghost" />
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </Card>
      <div className={`${s.grid} ${s.grid2}`}>
        <Card title="Añadir tarjeta">
          <AddCardForm mode={cardMode()} publishableKey={stripePublishableKey()} resumeSetupIntent={seti} />
        </Card>
        <Card title="Añadir cuenta para domiciliación">
          <AddBankAccountForm holder={holder} />
        </Card>
      </div>
    </div>
  );
}
