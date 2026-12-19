'use client';
import { useEffect, useRef, useState } from 'react';
import { buttonClass, Notice } from '@/components/panel/ui';
import f from '@/components/panel/forms.module.css';
import { getStripe, STRIPE_APPEARANCE, type StripeElements, type StripeJs } from './stripe-js';
import s from './cuenta.module.css';

/**
 * Datos de tarjeta con Stripe Elements (o la tarjeta de prueba del modo demo). Confirma en el navegador el
 * SetupIntent (guardar tarjeta) o el PaymentIntent (pagar) y devuelve su id; el servidor lo comprueba luego
 * en Stripe. Con 3-D Secure Stripe puede redirigir: vuelve a `returnUrl` con el id en la URL.
 */
export function CardEntry({ mode, kind, clientSecret, intentId, publishableKey, submitLabel, returnUrl, onConfirmed, onCancel }: {
  mode: 'stripe' | 'mock';
  kind: 'setup' | 'payment';
  clientSecret: string;
  intentId: string;
  publishableKey: string | null;
  submitLabel: string;
  returnUrl: string;
  onConfirmed: (intentId: string) => void;
  onCancel: () => void;
}) {
  const mountRef = useRef<HTMLDivElement>(null);
  const [stripe, setStripe] = useState<{ js: StripeJs; elements: StripeElements } | null>(null);
  const [ready, setReady] = useState(mode === 'mock');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (mode !== 'stripe') return;
    if (!publishableKey) {
      setError('El pago con tarjeta no está configurado.');
      return;
    }
    let cancelled = false;
    let destroy: (() => void) | null = null;
    getStripe(publishableKey)
      .then(js => {
        if (cancelled || !mountRef.current) return;
        const elements = js.elements({ clientSecret, appearance: STRIPE_APPEARANCE, locale: 'es' });
        const element = elements.create('payment', { layout: 'tabs' });
        element.on('ready', () => setReady(true));
        element.mount(mountRef.current);
        destroy = () => element.destroy();
        setStripe({ js, elements });
      })
      .catch((e: unknown) => setError(e instanceof Error ? e.message : 'No hemos podido cargar el formulario de pago.'));
    return () => {
      cancelled = true;
      destroy?.();
    };
  }, [mode, publishableKey, clientSecret]);

  async function submit() {
    setError(null);
    if (mode === 'mock') {
      onConfirmed(intentId);
      return;
    }
    if (!stripe) return;
    setBusy(true);
    try {
      const params = { elements: stripe.elements, confirmParams: { return_url: returnUrl }, redirect: 'if_required' as const };
      const r = kind === 'setup' ? await stripe.js.confirmSetup(params) : await stripe.js.confirmPayment(params);
      if (r.error) setError(r.error.message ?? 'La tarjeta no se ha podido confirmar.');
      else onConfirmed(intentId);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className={s.section}>
      {mode === 'mock' ? (
        <div className={s.mockCard} data-testid="mock-card">
          <span>Modo demostración: no se carga Stripe y no se cobra nada.</span>
          <strong>4242 4242 4242 4242 · 12/29 · 123</strong>
          <span>Tarjeta de prueba simulada.</span>
        </div>
      ) : (
        <div ref={mountRef} className={s.cardElement} aria-busy={!ready} />
      )}
      {error && <Notice tone="danger">{error}</Notice>}
      <div className={f.actions}>
        <button type="button" className={buttonClass('primary')} onClick={() => void submit()} disabled={!ready || busy}>{busy ? 'Confirmando…' : submitLabel}</button>
        <button type="button" className={buttonClass('ghost')} onClick={onCancel} disabled={busy}>Cancelar</button>
      </div>
      <p className={f.help} style={{ margin: 0 }}>Los datos de la tarjeta van directamente a Stripe, nuestra pasarela de pago. Cloudin no los ve ni los guarda.</p>
    </div>
  );
}
