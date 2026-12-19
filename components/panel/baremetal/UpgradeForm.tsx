'use client';
// Cambio de plan en dos pasos: 1) elegir plan y calcular el precio exacto con WHMCS (calconly);
// 2) elegir forma de pago, confirmar y crear el pedido (UpgradeProduct). El precio nunca sale del navegador.
import { useActionState, useState } from 'react';
import Link from 'next/link';
import { buttonClass, Notice } from '@/components/panel/ui';
import f from '@/components/panel/forms.module.css';
import { formatMoney } from '@/lib/panel/format';
import { orderUpgradeAction, quoteUpgradeAction } from '@/server/baremetal/actions';
import type { OrderOk, QuoteOk } from '@/server/baremetal/operations';
import type { ServiceRoute } from '@/server/baremetal/sections';
import { Feedback, useFormToken, type FormState } from './Feedback';
import s from './baremetal.module.css';
import { ticketLink } from '@/components/panel/soporte/ticket-link';

export interface PlanOption {
  pid: number;
  name: string;
  recurringCents: number;
  currency: string;
  direction: 'up' | 'down' | 'same';
}

export interface UpgradeFormProps {
  serviceId: number;
  route: ServiceRoute;
  cycleLabel: string;
  plans: PlanOption[];
  gateways: { value: string; label: string }[];
  defaultGateway: string;
  writeEnabled: boolean;
  token: string;
}

const DIRECTION_LABEL = { up: 'Superior', down: 'Inferior', same: 'Mismo precio' } as const;

export function UpgradeForm({ serviceId, route, cycleLabel, plans, gateways, defaultGateway, writeEnabled, token: initialToken }: UpgradeFormProps) {
  const [quoteState, quoteAction, quoting] = useActionState<FormState<QuoteOk>, FormData>(quoteUpgradeAction, { ok: null });
  const [orderState, orderAction, ordering] = useActionState<FormState<OrderOk>, FormData>(orderUpgradeAction, { ok: null });
  const token = useFormToken(initialToken, orderState);
  const [selected, setSelected] = useState<number | null>(null);
  const quote = quoteState.ok === true && quoteState.quote.pid === selected ? quoteState.quote : null;

  if (orderState.ok === true) {
    return (
      <Notice tone="success" title="Pedido de cambio de plan creado">
        Hemos creado el pedido n.º {orderState.orderId}.{' '}
        {orderState.invoiceId ? (
          <>Cuando pagues la <Link href={`/panel/facturas/${orderState.invoiceId}/`}>factura #{orderState.invoiceId}</Link> aplicaremos el cambio.</>
        ) : (
          <>Aplicaremos el cambio en breve y te avisaremos por email.</>
        )}
      </Notice>
    );
  }

  return (
    <div className={f.form}>
      <form action={quoteAction} className={f.form} aria-label="Elegir plan">
        <input type="hidden" name="serviceId" value={serviceId} />
        <input type="hidden" name="route" value={route} />
        <fieldset className={s.plans}>
          <legend className={f.label} style={{ marginBottom: 8 }}>Planes disponibles ({cycleLabel.toLowerCase()})</legend>
          {plans.map(p => (
            <label key={p.pid} className={s.plan}>
              <input type="radio" name="pid" value={p.pid} checked={selected === p.pid} onChange={() => setSelected(p.pid)} required />
              <span className={s.planName}>
                {p.name}
                <span className={s.sub}>{DIRECTION_LABEL[p.direction]}</span>
              </span>
              <span className={s.planPrice}>{formatMoney(p.recurringCents, p.currency)}</span>
            </label>
          ))}
        </fieldset>
        <div className={f.actions}>
          <button type="submit" className={buttonClass('secondary')} disabled={quoting || selected === null}>{quoting ? 'Calculando…' : 'Calcular precio'}</button>
          <span className={f.help}>El precio exacto lo calcula nuestro sistema de facturación con los días que quedan del periodo.</span>
        </div>
        <Feedback state={quoteState} />
      </form>

      {quote && (
        <form action={orderAction} className={f.form} aria-label="Confirmar cambio de plan">
          <input type="hidden" name="serviceId" value={serviceId} />
          <input type="hidden" name="route" value={route} />
          <input type="hidden" name="pid" value={quote.pid} />
          <input type="hidden" name="token" value={token} />
          <div className={s.quote} data-testid="upgrade-quote">
            <span className={f.label}>Cambio a {quote.planName}</span>
            <span className={s.quoteTotal}>{formatMoney(quote.priceCents, quote.currency)}</span>
            <span className={f.help}>
              A pagar ahora por el resto del periodo{quote.daysUntilRenewal !== null ? ` (${quote.daysUntilRenewal} ${quote.daysUntilRenewal === 1 ? 'día' : 'días'})` : ''}, impuestos aparte.
              {quote.newRecurringCents !== null && <> Después pagarás {formatMoney(quote.newRecurringCents, quote.currency)} por periodo.</>}
            </span>
          </div>
          {!writeEnabled && (
            <Notice tone="warning" title="Todavía no disponible desde el panel">
              Puedes calcular el precio, pero el pedido aún no se puede crear desde aquí. <Link href={ticketLink({ serviceId, subject: `Cambio de plan a ${quote.planName}`, department: 'comercial' })}>Pídelo por ticket</Link> y lo hacemos nosotros.
            </Notice>
          )}
          <label className={f.field} style={{ maxWidth: 320 }}>
            <span className={f.label}>Forma de pago</span>
            <select className={f.select} name="gateway" defaultValue={defaultGateway}>
              {gateways.map(g => <option key={g.value} value={g.value}>{g.label}</option>)}
            </select>
          </label>
          <label className={f.check}>
            <input type="checkbox" name="confirm" required />
            Quiero cambiar a {quote.planName} y acepto la factura del cambio.
          </label>
          <div className={f.actions}>
            <button type="submit" className={buttonClass('primary')} disabled={ordering || !writeEnabled}>{ordering ? 'Creando el pedido…' : 'Confirmar cambio de plan'}</button>
          </div>
          <Feedback state={orderState} />
        </form>
      )}
    </div>
  );
}
