'use client';
// Revisión y pago: forma de pago, códigos de transferencia (EPP), condiciones y «Confirmar pedido».
// Envía a placeOrderAction (AddOrder en WHMCS). Los códigos EPP no se guardan: van directos al pedido.
import { useActionState, useState } from 'react';
import { placeOrderAction } from '@/app/(site)/comprar/actions';
import { useHardRedirect } from '@/components/login/hooks';
import { initialCheckoutState } from './form-state';
import { withHardRedirect } from './hard-redirect';
import { SubmitButton } from './SubmitButton';
import s from './Checkout.module.css';

export interface PaymentOption {
  value: 'stripe' | 'banktransfer' | 'directdebit';
  title: string;
  hint: string;
}

export function ReviewForm({ methods, transfers, totalLabel }: { methods: PaymentOption[]; transfers: string[]; totalLabel: string }) {
  const [state, action] = useActionState(withHardRedirect(placeOrderAction, prev => prev), initialCheckoutState);
  useHardRedirect(state);
  const [method, setMethod] = useState<string>(state.values?.paymentMethod ?? methods[0]?.value ?? '');
  const e = state.fieldErrors ?? {};
  return (
    <form className={s.form} action={action} noValidate aria-label="Confirmar el pedido">
      {transfers.length > 0 && (
        <section className={s.card}>
          <h2 className={s.h2}>Códigos de transferencia</h2>
          <p className={s.muted} style={{ marginBottom: 14 }}>Pídelo a tu registrador actual (a veces se llama «código EPP» o «authcode»). Comprueba que el dominio no está bloqueado.</p>
          {transfers.map((domain, i) => (
            <div className={s.field} key={domain}>
              <label className={s.label} htmlFor={`epp-${i}`}>Código de {domain}</label>
              <input id={`epp-${i}`} className={s.input} name={`epp:${domain}`} type="text" autoComplete="off" spellCheck={false} required maxLength={64} />
            </div>
          ))}
        </section>
      )}
      <section className={s.card}>
        <fieldset className={s.fieldset}>
          <legend className={s.h2}>¿Cómo quieres pagar?</legend>
          <div className={s.options} style={{ marginTop: 12 }}>
            {methods.map(m => (
              <label key={m.value} className={s.option}>
                <input type="radio" name="paymentMethod" value={m.value} checked={method === m.value} onChange={() => setMethod(m.value)} />
                <span className={s.optionTitle}>{m.title}</span>
                <span className={s.optionHint}>{m.hint}</span>
              </label>
            ))}
          </div>
          {e.paymentMethod && <span className={s.fieldError}>{e.paymentMethod}</span>}
        </fieldset>
      </section>
      <section className={s.cardSoft}>
        <div className={s.form}>
          <label className={s.check}>
            <input type="checkbox" name="acceptTerms" aria-invalid={!!e.acceptTerms} />
            <span>He leído y acepto el <a href="/aviso-legal/" target="_blank" rel="noopener">aviso legal y las condiciones del servicio</a> y la <a href="/privacidad/" target="_blank" rel="noopener">política de privacidad</a>.</span>
          </label>
          {e.acceptTerms && <span className={s.fieldError}>{e.acceptTerms}</span>}
          <label className={s.check}>
            <input type="checkbox" name="startNow" aria-invalid={!!e.startNow} />
            <span>Quiero que el servicio empiece ya. Sé que, una vez activado, si desisto en los 14 días siguientes pagaré la parte ya prestada.</span>
          </label>
          {e.startNow && <span className={s.fieldError}>{e.startNow}</span>}
          {state.status === 'error' && state.message && (
            <p className={s.error} role="alert">{state.message} {state.fallbackLink && <a href={state.fallbackLink.href}>{state.fallbackLink.label}</a>}</p>
          )}
          <SubmitButton pendingText="Enviando el pedido…" block>Confirmar pedido · {totalLabel}</SubmitButton>
          <p className={s.muted}>Al confirmar creamos el pedido y su factura. {method === 'stripe' ? 'Después pagas con tarjeta.' : 'Te explicamos cómo pagar en el paso siguiente.'}</p>
        </div>
      </section>
    </form>
  );
}
