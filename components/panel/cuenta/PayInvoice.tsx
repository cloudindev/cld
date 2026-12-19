'use client';
import { startTransition, useActionState, useEffect, useState } from 'react';
import { CreditCard, Landmark, Wallet, ExternalLink } from 'lucide-react';
import { buttonClass, Notice } from '@/components/panel/ui';
import { formatMoney } from '@/lib/panel/format';
import { applyCreditAction, confirmCardPaymentAction, payWithSavedCardAction, startCardPaymentAction, type CardPaymentStart } from '@/server/cuenta/actions/billing';
import type { PaymentOptions } from '@/server/cuenta/invoices';
import { IDLE, type ActionState } from '@/server/cuenta/state';
import { ActionNotice } from './ActionNotice';
import { reloadWithFlash } from './flash';
import { CardEntry } from './CardEntry';
import s from './cuenta.module.css';

function fd(entries: Record<string, string>): FormData {
  const form = new FormData();
  for (const [k, v] of Object.entries(entries)) form.set(k, v);
  return form;
}

/**
 * Cómo pagar una factura pendiente, de lo más directo a lo menos: saldo a favor, tarjeta guardada, tarjeta
 * nueva (Stripe), transferencia y, como último recurso, el área de cliente de WHMCS. Cada opción solo
 * aparece si se puede usar; las que dependen de un permiso o interruptor lo dicen al pulsarlas.
 */
export function PayInvoice({ invoiceId, options, publishableKey, showWhmcsFallback, resumePaymentIntent }: {
  invoiceId: number;
  options: PaymentOptions;
  publishableKey: string | null;
  showWhmcsFallback: boolean;
  /** `?payment_intent=pi_…` al volver de 3-D Secure. */
  resumePaymentIntent: string | null;
}) {
  const id = String(invoiceId);
  const [credit, applyCredit, applying] = useActionState<ActionState, FormData>(applyCreditAction, IDLE);
  const [saved, paySaved, payingSaved] = useActionState<ActionState, FormData>(payWithSavedCardAction, IDLE);
  const [started, startCard, starting] = useActionState<ActionState<CardPaymentStart>, FormData>(startCardPaymentAction, IDLE);
  const [confirmed, confirmCard, confirming] = useActionState<ActionState, FormData>(confirmCardPaymentAction, IDLE);
  const [showCard, setShowCard] = useState(false);

  useEffect(() => {
    if (started.status === 'ok') setShowCard(true);
  }, [started]);
  useEffect(() => {
    if (resumePaymentIntent) startTransition(() => confirmCard(fd({ invoiceId: id, paymentIntentId: resumePaymentIntent })));
  }, [resumePaymentIntent, id, confirmCard]);

  // Pago hecho: se recarga la factura entera (estado, pendiente y pagos salen de WHMCS) con el aviso.
  const done = [credit, saved, confirmed].find(st => st.status === 'ok');
  useEffect(() => {
    if (done && done.status === 'ok') reloadWithFlash(done.message, `/panel/facturas/${id}/`);
  }, [done, id]);

  const amount = formatMoney(options.balanceCents, options.currency);
  const card = started.status === 'ok' && started.data ? started.data : null;

  return (
    <div className={s.payOptions}>
      {done && done.status === 'ok' && <Notice tone="success" title="Pago registrado">{done.message}</Notice>}
      {options.directDebit && (
        <Notice tone="info" title="Se cobrará por domiciliación">
          Esta factura se carga en tu cuenta{options.directDebit.lastFour ? ` ···· ${options.directDebit.lastFour}` : ''} en la fecha de vencimiento. No tienes que hacer nada; si prefieres pagarla ya, elige otra opción.
        </Notice>
      )}

      {options.credit && (
        <form action={applyCredit} className={s.payOption}>
          <input type="hidden" name="invoiceId" value={id} />
          <div>
            <h3><Wallet size={16} aria-hidden="true" /> Usar tu saldo a favor</h3>
            <p>Tienes {formatMoney(options.credit.availableCents, options.currency)}. Se aplicarán {formatMoney(options.credit.applicableCents, options.currency)}{options.credit.applicableCents < options.balanceCents ? ' y quedará el resto pendiente' : ''}.</p>
          </div>
          <button type="submit" className={buttonClass('secondary')} disabled={applying}>{applying ? 'Aplicando…' : 'Aplicar saldo'}</button>
          <div style={{ flexBasis: '100%' }}><ActionNotice state={credit.status === 'ok' ? IDLE : credit} /></div>
        </form>
      )}

      {options.savedCard && (
        <form action={paySaved} className={s.payOption}>
          <input type="hidden" name="invoiceId" value={id} />
          <div>
            <h3><CreditCard size={16} aria-hidden="true" /> Pagar con tu tarjeta guardada</h3>
            <p>{options.savedCard.label}</p>
          </div>
          <button type="submit" className={buttonClass('primary')} disabled={payingSaved}>{payingSaved ? 'Cobrando…' : `Pagar ${amount}`}</button>
          <div style={{ flexBasis: '100%' }}><ActionNotice state={saved.status === 'ok' ? IDLE : saved} /></div>
        </form>
      )}

      {options.card !== 'off' ? (
        <div className={`${s.payOption} ${s.payOptionWide}`}>
          <div>
            <h3><CreditCard size={16} aria-hidden="true" /> Pagar con otra tarjeta</h3>
            <p>Visa, Mastercard y American Express, con la seguridad de Stripe.</p>
          </div>
          {showCard && card ? (
            <CardEntry
              mode={options.card}
              kind="payment"
              clientSecret={card.clientSecret}
              intentId={card.paymentIntentId}
              publishableKey={publishableKey}
              submitLabel={`Pagar ${formatMoney(card.amountCents, card.currency)}`}
              returnUrl={typeof window === 'undefined' ? '' : `${window.location.origin}/panel/facturas/${id}/`}
              onConfirmed={pi => startTransition(() => confirmCard(fd({ invoiceId: id, paymentIntentId: pi })))}
              onCancel={() => setShowCard(false)}
            />
          ) : (
            <form action={startCard}>
              <input type="hidden" name="invoiceId" value={id} />
              <button type="submit" className={buttonClass('secondary')} disabled={starting}>{starting ? 'Preparando…' : 'Pagar con tarjeta'}</button>
            </form>
          )}
          {confirming && <Notice tone="info">Registrando el pago…</Notice>}
          <ActionNotice state={started.status === 'ok' ? IDLE : started} />
          <ActionNotice state={confirmed.status === 'ok' ? IDLE : confirmed} />
        </div>
      ) : (
        <div className={s.payOption}>
          <div>
            <h3><CreditCard size={16} aria-hidden="true" /> Pagar con tarjeta</h3>
            <p>El pago con tarjeta desde el panel todavía no está activo.{showWhmcsFallback ? ' Mientras tanto puedes pagar en el área de cliente (abajo).' : ''}</p>
          </div>
        </div>
      )}

      {options.bankTransfer.available && (
        <div className={`${s.payOption} ${s.payOptionWide}`} data-testid="bank-transfer">
          <div>
            <h3><Landmark size={16} aria-hidden="true" /> Pagar por transferencia</h3>
            <p>Indica el concepto para que la identifiquemos. Se marca como pagada cuando llega (1 o 2 días laborables).</p>
          </div>
          {options.bankTransfer.details ? (
            <dl className={s.bankGrid}>
              <dt>Titular</dt><dd>{options.bankTransfer.details.holder}</dd>
              <dt>IBAN</dt><dd>{options.bankTransfer.details.iban}</dd>
              {options.bankTransfer.details.bic && (<><dt>BIC</dt><dd>{options.bankTransfer.details.bic}</dd></>)}
              {options.bankTransfer.details.bank && (<><dt>Banco</dt><dd>{options.bankTransfer.details.bank}</dd></>)}
              <dt>Importe</dt><dd>{amount}</dd>
              <dt>Concepto</dt><dd>{options.bankTransfer.reference}</dd>
            </dl>
          ) : (
            <p className={s.subtle} style={{ margin: 0 }}>Los datos bancarios están en el PDF de la factura. Usa como concepto «{options.bankTransfer.reference}».</p>
          )}
          {options.bankTransfer.details?.demo && <p className={s.subtle} style={{ margin: 0 }}>Datos ficticios de la demo.</p>}
        </div>
      )}

      {showWhmcsFallback && (
        <form method="post" action={`/panel/facturas/${id}/whmcs/`} className={s.payOption}>
          <div>
            <h3><ExternalLink size={16} aria-hidden="true" /> Pagar en el área de cliente</h3>
            <p>Si ninguna opción te sirve, abre la factura en nuestro sistema de facturación, con todas sus formas de pago.</p>
          </div>
          <button type="submit" className={buttonClass('ghost')}>Abrir el área de cliente</button>
        </form>
      )}
    </div>
  );
}
