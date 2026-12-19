/**
 * Fachada mínima y tipada de Stripe.js (copiada de OLA src/components/billing/stripe-js.ts). Stripe exige
 * cargar `js.stripe.com/v3` en tiempo de ejecución (así el alcance PCI se queda en Stripe): los datos de la
 * tarjeta van del navegador a Stripe y nunca pasan por el servidor de Cloudin. La clave publicable es el
 * único valor de Stripe que llega al navegador.
 */

const STRIPE_JS_URL = 'https://js.stripe.com/v3';

export interface StripeElement {
  mount(target: string | HTMLElement): void;
  destroy(): void;
  on(event: 'ready' | 'change', handler: (payload: { complete?: boolean }) => void): void;
}

export interface StripeElements {
  create(type: 'payment', options?: Record<string, unknown>): StripeElement;
}

export interface StripeJsError {
  type: string;
  code?: string;
  message?: string;
}

export interface StripeJs {
  elements(options: { clientSecret: string; appearance?: Record<string, unknown>; locale?: string }): StripeElements;
  confirmSetup(options: { elements: StripeElements; confirmParams?: { return_url?: string }; redirect?: 'always' | 'if_required' }): Promise<{ setupIntent?: { id: string; status: string }; error?: StripeJsError }>;
  confirmPayment(options: { elements: StripeElements; confirmParams?: { return_url?: string }; redirect?: 'always' | 'if_required' }): Promise<{ paymentIntent?: { id: string; status: string }; error?: StripeJsError }>;
}

type StripeFactory = (publishableKey: string, options?: { locale?: string }) => StripeJs;

declare global {
  interface Window {
    Stripe?: StripeFactory;
  }
}

let loading: Promise<StripeFactory> | null = null;

function loadScript(): Promise<StripeFactory> {
  if (typeof window === 'undefined') return Promise.reject(new Error('Stripe.js solo se carga en el navegador'));
  if (window.Stripe) return Promise.resolve(window.Stripe);
  if (loading) return loading;
  loading = new Promise<StripeFactory>((resolve, reject) => {
    const script = document.createElement('script');
    script.src = STRIPE_JS_URL;
    script.async = true;
    script.addEventListener('load', () => (window.Stripe ? resolve(window.Stripe) : reject(new Error('Stripe.js no está disponible'))), { once: true });
    script.addEventListener('error', () => {
      loading = null;
      reject(new Error('No hemos podido cargar el formulario de pago'));
    }, { once: true });
    document.head.appendChild(script);
  });
  return loading;
}

export async function getStripe(publishableKey: string): Promise<StripeJs> {
  const factory = await loadScript();
  return factory(publishableKey, { locale: 'es' });
}

/** Apariencia de Stripe Elements con los colores del panel de Cloudin. */
export const STRIPE_APPEARANCE: Record<string, unknown> = {
  theme: 'stripe',
  variables: { fontFamily: 'Poppins, system-ui, sans-serif', borderRadius: '8px', colorPrimary: '#01213a', colorText: '#1c2b39', colorDanger: '#b3261e' },
};
