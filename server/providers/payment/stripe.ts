import { env } from '../../env';
import { notConfiguredProvider } from '../stub';
import { StripeHttpPayments } from './stripe-http';
import type { PaymentProvider } from './types';

/**
 * Cliente real de Stripe (área «cuenta», 2026-12-19): `StripeHttpPayments` (stripe-http.ts), por HTTP y sin
 * SDK. No hay claves de Stripe de Cloudin todavía (NO usar las de OLA): sin `STRIPE_SECRET_KEY` el
 * proveedor es «no configurado» y el panel no ofrece tarjeta. Los importes salen SIEMPRE de WHMCS.
 */
export function createStripePayments(options: { configured: boolean; secretKey?: string; publishableKey?: string | null }): PaymentProvider {
  const e = env();
  const secretKey = options.secretKey ?? e.STRIPE_SECRET_KEY;
  if (!options.configured || !secretKey) {
    return notConfiguredProvider<PaymentProvider>('stripe', { name: 'stripe', configured: false }, 'falta STRIPE_SECRET_KEY');
  }
  return new StripeHttpPayments({ secretKey, publishableKey: options.publishableKey ?? e.NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY ?? null });
}
