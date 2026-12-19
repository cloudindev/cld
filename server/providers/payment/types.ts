/**
 * PaymentProvider (Stripe, opcional). El panel NUNCA ve un número de tarjeta: el navegador habla con
 * Stripe (Stripe Elements) y aquí solo llegan identificadores (`pm_…`, `seti_…`, `pi_…`).
 *
 * Flujos previstos:
 *  - Guardar tarjeta: `createSetupIntent` → Elements confirma en el navegador → `describePaymentMethod`
 *    → `Billing.addPayMethod({ type: 'remote_card', gateway: 'stripe', remoteToken })`.
 *  - Pagar factura: `createInvoicePayment` (importe y moneda tomados de WHMCS, nunca del navegador) →
 *    Elements confirma → webhook/consulta `getPayment` → WHMCS registra el pago (AddInvoicePayment,
 *    permiso pendiente) o, mientras tanto, pago por SSO en `viewinvoice.php`.
 * Interruptor: no hay escritura en Stripe sin STRIPE_SECRET_KEY; en modo simulado todo es ficticio.
 */

export interface SetupIntentResult {
  setupIntentId: string;
  clientSecret: string;
  publishableKey: string | null;
}

export interface PaymentMethodSummary {
  paymentMethodId: string;
  brand: string | null;
  lastFour: string | null;
  expiry: string | null;
}

export interface InvoicePaymentInput {
  invoiceId: number;
  clientId: number;
  amountCents: number;
  currency: string;
  customerEmail: string;
}

export interface PaymentIntentResult {
  paymentIntentId: string;
  clientSecret: string;
  status: 'requires_payment_method' | 'requires_confirmation' | 'requires_action' | 'processing' | 'succeeded' | 'canceled';
}

/** Estado de un SetupIntent tras confirmarlo en el navegador (área «cuenta»). */
export interface SetupIntentStatus {
  setupIntentId: string;
  status: 'requires_payment_method' | 'requires_confirmation' | 'requires_action' | 'processing' | 'succeeded' | 'canceled';
  customerId: string | null;
  paymentMethodId: string | null;
}

export interface PaymentProvider {
  readonly name: 'stripe' | 'mock';
  readonly configured: boolean;
  ensureCustomer(input: { clientId: number; email: string; name: string }): Promise<{ customerId: string }>;
  createSetupIntent(customerId: string): Promise<SetupIntentResult>;
  describePaymentMethod(paymentMethodId: string): Promise<PaymentMethodSummary>;
  createInvoicePayment(input: InvoicePaymentInput): Promise<PaymentIntentResult>;
  getPayment(paymentIntentId: string): Promise<PaymentIntentResult & { amountCents: number; invoiceId: number | null }>;
  /** Lee un SetupIntent para comprobar, en el servidor, que es del cliente y que terminó bien (área «cuenta»). */
  getSetupIntent(setupIntentId: string): Promise<SetupIntentStatus>;
}
