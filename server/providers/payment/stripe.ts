import { notConfiguredProvider } from '../stub';
import type { PaymentProvider } from './types';

/**
 * Cliente real de Stripe. ESTADO: esqueleto (no hay claves de Stripe de Cloudin; NO usar las de OLA).
 * Lo implementa el agente de Cuenta/Compra con el SDK oficial `stripe` (añadirlo como dependencia) o con
 * `fetch` a https://api.stripe.com/v1 y STRIPE_SECRET_KEY. Los importes salen SIEMPRE de WHMCS.
 */
export function createStripePayments(options: { configured: boolean }): PaymentProvider {
  return notConfiguredProvider<PaymentProvider>('stripe', { name: 'stripe', configured: false }, options.configured ? 'cliente de Stripe pendiente de implementar' : 'falta STRIPE_SECRET_KEY');
}
