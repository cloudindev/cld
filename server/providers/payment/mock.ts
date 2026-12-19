import type { InvoicePaymentInput, PaymentIntentResult, PaymentMethodSummary, PaymentProvider, SetupIntentResult, SetupIntentStatus } from './types';

/** Stripe simulado: identificadores ficticios; los pagos «se completan» al consultarlos. */
export class MockPayments implements PaymentProvider {
  readonly name = 'mock' as const;
  readonly configured = true;
  private seq = 0;
  private intents = new Map<string, { amountCents: number; invoiceId: number }>();
  /** SetupIntent → cliente de Stripe (área «cuenta»). */
  private setups = new Map<string, string>();

  async ensureCustomer(input: { clientId: number }): Promise<{ customerId: string }> {
    return { customerId: `cus_mock_${input.clientId}` };
  }

  async createSetupIntent(customerId: string): Promise<SetupIntentResult> {
    const id = `seti_mock_${++this.seq}`;
    this.setups.set(id, customerId);
    return { setupIntentId: id, clientSecret: `${id}_secret_mock`, publishableKey: null };
  }

  async describePaymentMethod(paymentMethodId: string): Promise<PaymentMethodSummary> {
    return { paymentMethodId, brand: 'visa', lastFour: '4242', expiry: '12/29' };
  }

  async createInvoicePayment(input: InvoicePaymentInput): Promise<PaymentIntentResult> {
    const id = `pi_mock_${++this.seq}`;
    this.intents.set(id, { amountCents: input.amountCents, invoiceId: input.invoiceId });
    return { paymentIntentId: id, clientSecret: `${id}_secret_mock`, status: 'requires_payment_method' };
  }

  async getPayment(paymentIntentId: string) {
    const i = this.intents.get(paymentIntentId);
    return {
      paymentIntentId,
      clientSecret: `${paymentIntentId}_secret_mock`,
      status: i ? ('succeeded' as const) : ('canceled' as const),
      amountCents: i?.amountCents ?? 0,
      invoiceId: i?.invoiceId ?? null,
    };
  }

  /** En el simulado la tarjeta «se confirma» sola: el SetupIntent existe → `succeeded` con un `pm_mock_…`. */
  async getSetupIntent(setupIntentId: string): Promise<SetupIntentStatus> {
    const customerId = this.setups.get(setupIntentId) ?? null;
    return {
      setupIntentId,
      status: customerId ? 'succeeded' : 'canceled',
      customerId,
      paymentMethodId: customerId ? `pm_mock_${setupIntentId.replace(/\D/g, '')}` : null,
    };
  }
}
