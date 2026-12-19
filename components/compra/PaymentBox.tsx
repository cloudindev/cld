'use client';
// Pago con tarjeta de la factura del pedido. Con Stripe real: Payment Element de Stripe.js (los datos de la
// tarjeta van del navegador a Stripe; aquí solo llegan ids `pi_…`). Con la pasarela simulada: un botón que
// «paga» con la tarjeta de prueba. En los dos casos el servidor comprueba el cobro y lo apunta en WHMCS.
import { useCallback, useEffect, useRef, useState } from 'react';
import { confirmPaymentAction, payWithTestCardAction, startPaymentAction } from '@/app/(site)/comprar/actions';
import s from './Checkout.module.css';

interface StripeElement { mount(el: HTMLElement): void; destroy(): void }
interface StripeElements { create(type: 'payment', options?: Record<string, unknown>): StripeElement }
interface StripeConfirmResult { error?: { message?: string }; paymentIntent?: { id: string; status: string } }
interface StripeClient {
  elements(options: { clientSecret: string; locale?: string; appearance?: Record<string, unknown> }): StripeElements;
  confirmPayment(options: { elements: StripeElements; confirmParams: { return_url: string }; redirect: 'if_required' }): Promise<StripeConfirmResult>;
}
type StripeFactory = (publishableKey: string, options?: { locale?: string }) => StripeClient;

const DONE = '/comprar/confirmacion/';

function loadStripeJs(): Promise<StripeFactory> {
  const w = window as unknown as { Stripe?: StripeFactory };
  if (w.Stripe) return Promise.resolve(w.Stripe);
  return new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = 'https://js.stripe.com/v3/';
    script.async = true;
    script.onload = () => (w.Stripe ? resolve(w.Stripe) : reject(new Error('Stripe.js')));
    script.onerror = () => reject(new Error('Stripe.js'));
    document.head.appendChild(script);
  });
}

export function PaymentBox({ mode, publishableKey, amountLabel, invoiceHref }: { mode: 'mock' | 'stripe'; publishableKey: string | null; amountLabel: string; invoiceHref: string }) {
  const [status, setStatus] = useState<'idle' | 'loading' | 'ready' | 'paying' | 'error' | 'pending'>(mode === 'mock' ? 'ready' : 'loading');
  const [message, setMessage] = useState<string | null>(null);
  const mountRef = useRef<HTMLDivElement>(null);
  const stripeRef = useRef<{ stripe: StripeClient; elements: StripeElements } | null>(null);

  const finish = useCallback(async (paymentIntentId: string) => {
    setStatus('paying');
    const r = await confirmPaymentAction(paymentIntentId);
    if (r.status === 'paid') window.location.assign(DONE);
    else {
      setStatus(r.status === 'pending' ? 'pending' : 'error');
      setMessage(r.message ?? null);
    }
  }, []);

  useEffect(() => {
    if (mode !== 'stripe') return;
    let element: StripeElement | null = null;
    let cancelled = false;
    (async () => {
      // Vuelta de una verificación 3-D Secure: Stripe añade ?payment_intent=pi_… a la URL.
      const back = new URLSearchParams(window.location.search).get('payment_intent');
      if (back) return finish(back);
      if (!publishableKey) {
        setStatus('error');
        setMessage('El pago con tarjeta no está disponible ahora mismo.');
        return;
      }
      const started = await startPaymentAction();
      if (cancelled) return;
      if (started.status === 'paid') return window.location.assign(DONE);
      if (started.status !== 'ready' || !started.clientSecret) {
        setStatus('error');
        setMessage(started.message ?? 'No hemos podido preparar el pago.');
        return;
      }
      try {
        const factory = await loadStripeJs();
        const stripe = factory(publishableKey, { locale: 'es' });
        const elements = stripe.elements({ clientSecret: started.clientSecret, locale: 'es', appearance: { theme: 'stripe', variables: { colorPrimary: '#01213a', fontFamily: 'Poppins, sans-serif', borderRadius: '7px' } } });
        element = elements.create('payment', { layout: 'tabs' });
        if (mountRef.current && !cancelled) {
          element.mount(mountRef.current);
          stripeRef.current = { stripe, elements };
          setStatus('ready');
        }
      } catch {
        setStatus('error');
        setMessage('No se ha podido cargar el formulario de pago. Revisa tu conexión o paga la factura desde tu panel.');
      }
    })();
    return () => {
      cancelled = true;
      element?.destroy();
    };
  }, [mode, publishableKey, finish]);

  async function payStripe() {
    const st = stripeRef.current;
    if (!st) return;
    setStatus('paying');
    setMessage(null);
    const result = await st.stripe.confirmPayment({ elements: st.elements, confirmParams: { return_url: `${window.location.origin}/comprar/pago/` }, redirect: 'if_required' });
    if (result.error) {
      setStatus('ready');
      setMessage(result.error.message ?? 'El pago no se ha completado.');
      return;
    }
    if (result.paymentIntent) await finish(result.paymentIntent.id);
  }

  async function payMock() {
    setStatus('paying');
    setMessage(null);
    const r = await payWithTestCardAction();
    if (r.status === 'paid') window.location.assign(DONE);
    else {
      setStatus('error');
      setMessage(r.message ?? 'El pago no se ha completado.');
    }
  }

  return (
    <div className={s.form} aria-live="polite">
      {mode === 'mock' ? (
        <p className={s.notice}><span className={s.noticeTitle}>Modo demostración</span>La pasarela es simulada: no se cobra nada ni se piden datos de tarjeta.</p>
      ) : (
        <div ref={mountRef} className={s.cardElement} aria-label="Datos de la tarjeta (formulario seguro de Stripe)">
          {status === 'loading' && <div className={s.skeleton} />}
        </div>
      )}
      {message && <p className={status === 'pending' ? s.warn : s.error} role="alert">{message} <a href={invoiceHref}>Ver la factura</a></p>}
      <button
        className={`${s.btn} ${s.btnBlock}`}
        type="button"
        onClick={mode === 'mock' ? payMock : payStripe}
        disabled={status !== 'ready' && status !== 'error'}
      >
        {status === 'paying' ? 'Procesando el pago…' : mode === 'mock' ? `Pagar ${amountLabel} con la tarjeta de prueba` : `Pagar ${amountLabel}`}
      </button>
    </div>
  );
}
