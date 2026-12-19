/** Estado que devuelven las Server Actions de la compra a sus formularios (área «compra»). */
export interface CheckoutFormState {
  status: 'idle' | 'error' | 'done' | 'redirect';
  /** Destino cuando `status` es `redirect` (ruta propia, validada en el servidor). */
  to?: string;
  message?: string;
  fieldErrors?: Record<string, string>;
  fallbackLink?: { label: string; href: string };
  /** Valores para no vaciar el formulario si hay errores (nunca contraseñas ni códigos EPP). */
  values?: Record<string, string>;
}

export const initialCheckoutState: CheckoutFormState = { status: 'idle' };
