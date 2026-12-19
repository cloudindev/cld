import { z } from 'zod';
import { ProviderError } from '../errors';
import type { InvoicePaymentInput, PaymentIntentResult, PaymentMethodSummary, PaymentProvider, SetupIntentResult, SetupIntentStatus } from './types';

/**
 * Cliente real de Stripe por HTTP (https://docs.stripe.com/api), sin el SDK: el repositorio no lo tiene y
 * bastan cinco llamadas. Área «cuenta» (2026-12-19). Basado en el adaptador de OLA (src/lib/stripe/http.ts).
 *
 * Reglas:
 *  - El panel NUNCA ve un número de tarjeta: el navegador habla con Stripe (Stripe Elements) y aquí solo
 *    llegan identificadores (`cus_…`, `seti_…`, `pm_…`, `pi_…`).
 *  - Los importes salen SIEMPRE de WHMCS (saldo pendiente de la factura), nunca del navegador.
 *  - Cada respuesta se reduce a los campos que usa el panel (zod descarta el resto): nada de la respuesta de
 *    Stripe llega entero a un componente, a un log ni a la base de datos.
 *  - Las creaciones llevan `Idempotency-Key` y no se reintentan.
 *  - Los errores se convierten en `ProviderError` (provider `stripe`): el cliente solo ve `customerMessage`.
 */

export const STRIPE_API = 'https://api.stripe.com/v1';
/** Versión fija de la API para que un cambio en la cuenta de Stripe no cambie las respuestas. */
export const STRIPE_API_VERSION = '2024-06-20';

export interface StripeHttpOptions {
  secretKey: string;
  publishableKey: string | null;
  apiUrl?: string;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
}

type FormValue = string | number | boolean | undefined;

const intentStatus = z.enum(['requires_payment_method', 'requires_confirmation', 'requires_action', 'processing', 'succeeded', 'canceled', 'requires_capture']);
const idOrObject = z.union([z.string(), z.object({ id: z.string() }), z.null()]).optional();

const customerSchema = z.object({ id: z.string() });
const customerSearchSchema = z.object({ data: z.array(customerSchema) });
const setupIntentSchema = z.object({
  id: z.string(),
  client_secret: z.string().nullable().optional(),
  status: intentStatus,
  customer: idOrObject,
  payment_method: idOrObject,
});
const paymentMethodSchema = z.object({
  id: z.string(),
  card: z.object({ brand: z.string().nullable().optional(), last4: z.string().nullable().optional(), exp_month: z.number().nullable().optional(), exp_year: z.number().nullable().optional() }).nullable().optional(),
});
const paymentIntentSchema = z.object({
  id: z.string(),
  client_secret: z.string().nullable().optional(),
  status: intentStatus,
  amount: z.number().int(),
  currency: z.string(),
  metadata: z.record(z.string()).optional().default({}),
});
const errorSchema = z.object({ error: z.object({ type: z.string().optional(), code: z.string().optional(), message: z.string().optional() }) });

function idOf(value: z.infer<typeof idOrObject>): string | null {
  if (!value) return null;
  return typeof value === 'string' ? value : value.id;
}

/** `requires_capture` no se usa (cobro inmediato): se trata como «procesando». */
function normalStatus(status: z.infer<typeof intentStatus>): PaymentIntentResult['status'] {
  return status === 'requires_capture' ? 'processing' : status;
}

/** Cuerpo `application/x-www-form-urlencoded` con la notación de Stripe (`metadata[clave]=valor`). */
export function stripeForm(fields: Record<string, FormValue | Record<string, FormValue> | FormValue[]>): string {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(fields)) {
    if (value === undefined) continue;
    if (Array.isArray(value)) {
      value.forEach((v, i) => {
        if (v !== undefined) params.append(`${key}[${i}]`, String(v));
      });
    } else if (typeof value === 'object') {
      for (const [k, v] of Object.entries(value)) if (v !== undefined) params.append(`${key}[${k}]`, String(v));
    } else params.append(key, String(value));
  }
  return params.toString();
}

export class StripeHttpPayments implements PaymentProvider {
  readonly name = 'stripe' as const;
  readonly configured = true;
  private readonly fetchImpl: typeof fetch;
  private readonly apiUrl: string;
  private readonly timeoutMs: number;

  constructor(private readonly o: StripeHttpOptions) {
    this.fetchImpl = o.fetchImpl ?? globalThis.fetch.bind(globalThis);
    this.apiUrl = (o.apiUrl ?? STRIPE_API).replace(/\/$/, '');
    this.timeoutMs = o.timeoutMs ?? 15_000;
  }

  /** Un cliente de Stripe por cliente de WHMCS, encontrado por `metadata.whmcs_client_id` o creado. */
  async ensureCustomer(input: { clientId: number; email: string; name: string }): Promise<{ customerId: string }> {
    const query = `metadata['whmcs_client_id']:'${input.clientId}'`;
    const found = await this.call('GET', `/customers/search?${new URLSearchParams({ query, limit: '1' })}`, customerSearchSchema, 'customers.search');
    if (found.data[0]) return { customerId: found.data[0].id };
    const created = await this.call(
      'POST',
      '/customers',
      customerSchema,
      'customers.create',
      stripeForm({ email: input.email, name: input.name || undefined, metadata: { whmcs_client_id: input.clientId, source: 'cloudin-panel' } }),
      `cld-cus-${input.clientId}`,
    );
    return { customerId: created.id };
  }

  async createSetupIntent(customerId: string): Promise<SetupIntentResult> {
    const r = await this.call(
      'POST',
      '/setup_intents',
      setupIntentSchema,
      'setup_intents.create',
      stripeForm({ customer: customerId, usage: 'off_session', payment_method_types: ['card'] }),
    );
    if (!r.client_secret) throw this.invalid('setup_intents.create');
    return { setupIntentId: r.id, clientSecret: r.client_secret, publishableKey: this.o.publishableKey };
  }

  async getSetupIntent(setupIntentId: string): Promise<SetupIntentStatus> {
    assertStripeId(setupIntentId, 'seti_', 'setup_intents.retrieve');
    const r = await this.call('GET', `/setup_intents/${encodeURIComponent(setupIntentId)}`, setupIntentSchema, 'setup_intents.retrieve');
    return { setupIntentId: r.id, status: normalStatus(r.status), customerId: idOf(r.customer), paymentMethodId: idOf(r.payment_method) };
  }

  async describePaymentMethod(paymentMethodId: string): Promise<PaymentMethodSummary> {
    assertStripeId(paymentMethodId, 'pm_', 'payment_methods.retrieve');
    const r = await this.call('GET', `/payment_methods/${encodeURIComponent(paymentMethodId)}`, paymentMethodSchema, 'payment_methods.retrieve');
    const c = r.card ?? null;
    const expiry = c?.exp_month && c.exp_year ? `${String(c.exp_month).padStart(2, '0')}/${String(c.exp_year).slice(-2)}` : null;
    return { paymentMethodId: r.id, brand: c?.brand ?? null, lastFour: c?.last4 ?? null, expiry };
  }

  /** PaymentIntent por el saldo pendiente de una factura (importe de WHMCS). Idempotente por factura, importe y día. */
  async createInvoicePayment(input: InvoicePaymentInput): Promise<PaymentIntentResult> {
    if (!Number.isInteger(input.amountCents) || input.amountCents <= 0) throw new ProviderError('importe no válido', { provider: 'stripe', action: 'payment_intents.create', kind: 'api_error' });
    const customer = await this.ensureCustomer({ clientId: input.clientId, email: input.customerEmail, name: '' });
    const day = new Date().toISOString().slice(0, 10);
    const r = await this.call(
      'POST',
      '/payment_intents',
      paymentIntentSchema,
      'payment_intents.create',
      stripeForm({
        amount: input.amountCents,
        currency: input.currency.toLowerCase(),
        customer: customer.customerId,
        payment_method_types: ['card'],
        description: `Factura ${input.invoiceId} · Cloudin`,
        metadata: { whmcs_invoice_id: input.invoiceId, whmcs_client_id: input.clientId, source: 'cloudin-panel' },
      }),
      `cld-inv-${input.invoiceId}-${input.amountCents}-${day}`,
    );
    if (!r.client_secret) throw this.invalid('payment_intents.create');
    return { paymentIntentId: r.id, clientSecret: r.client_secret, status: normalStatus(r.status) };
  }

  async getPayment(paymentIntentId: string): Promise<PaymentIntentResult & { amountCents: number; invoiceId: number | null }> {
    assertStripeId(paymentIntentId, 'pi_', 'payment_intents.retrieve');
    const r = await this.call('GET', `/payment_intents/${encodeURIComponent(paymentIntentId)}`, paymentIntentSchema, 'payment_intents.retrieve');
    const invoiceId = Number(r.metadata.whmcs_invoice_id);
    return {
      paymentIntentId: r.id,
      // El secreto no vuelve a salir hacia el navegador: aquí solo se comprueba el estado.
      clientSecret: '',
      status: normalStatus(r.status),
      amountCents: r.amount,
      invoiceId: Number.isInteger(invoiceId) && invoiceId > 0 ? invoiceId : null,
    };
  }

  // ── fontanería ────────────────────────────────────────────────────────────

  private async call<T extends z.ZodTypeAny>(method: 'GET' | 'POST', path: string, schema: T, action: string, body?: string, idempotencyKey?: string): Promise<z.output<T>> {
    const headers: Record<string, string> = {
      authorization: `Bearer ${this.o.secretKey}`,
      'stripe-version': STRIPE_API_VERSION,
      accept: 'application/json',
    };
    if (body !== undefined) headers['content-type'] = 'application/x-www-form-urlencoded';
    if (idempotencyKey) headers['idempotency-key'] = idempotencyKey;
    let response: Response;
    try {
      response = await this.fetchImpl(`${this.apiUrl}${path}`, { method, headers, body, cache: 'no-store', signal: AbortSignal.timeout(this.timeoutMs) });
    } catch (error) {
      const timeout = error instanceof Error && error.name === 'TimeoutError';
      throw new ProviderError(timeout ? 'sin respuesta' : 'error de red', { provider: 'stripe', action, kind: timeout ? 'timeout' : 'network', cause: error });
    }
    const raw = await response.text().catch(() => '');
    let json: unknown = null;
    try {
      json = raw ? (JSON.parse(raw) as unknown) : null;
    } catch {
      throw new ProviderError('la respuesta no es JSON', { provider: 'stripe', action, kind: 'invalid_response', httpStatus: response.status });
    }
    if (!response.ok) {
      const e = errorSchema.safeParse(json);
      // El mensaje de Stripe no sale nunca hacia el cliente: solo el tipo y el código, para los registros.
      const detail = e.success ? `${e.data.error.type ?? 'error'}${e.data.error.code ? `:${e.data.error.code}` : ''}` : `HTTP ${response.status}`;
      const kind = response.status >= 500 ? 'server_error' : response.status === 401 || response.status === 403 ? 'permission_denied' : response.status === 404 ? 'not_found' : response.status === 402 ? 'api_error' : 'client_error';
      throw new ProviderError(detail, { provider: 'stripe', action, kind, httpStatus: response.status });
    }
    const parsed = schema.safeParse(json);
    if (!parsed.success) throw this.invalid(action, response.status);
    return parsed.data as z.output<T>;
  }

  private invalid(action: string, httpStatus?: number): ProviderError {
    return new ProviderError('forma inesperada', { provider: 'stripe', action, kind: 'invalid_response', httpStatus });
  }
}

/** Los ids que llegan del navegador se comprueban antes de ponerlos en una URL. */
export function assertStripeId(value: string, prefix: string, action: string): void {
  if (!new RegExp(`^${prefix}[A-Za-z0-9_]{6,120}$`).test(value)) throw new ProviderError('id no válido', { provider: 'stripe', action, kind: 'not_found' });
}
