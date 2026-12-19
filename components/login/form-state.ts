/** Estado que devuelven las Server Actions de acceso, alta y recuperación a sus formularios. */
export interface AuthFormState {
  status: 'idle' | 'error' | 'done' | 'redirect';
  /** Destino cuando `status` es `redirect` (ya validado en el servidor con safeNext). */
  to?: string;
  message?: string;
  fieldErrors?: Record<string, string>;
  fallbackLink?: { label: string; href: string };
  values?: Record<string, string>;
}

export const initialAuthState: AuthFormState = { status: 'idle' };
