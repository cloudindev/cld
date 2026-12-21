'use client';
// Compra: cada paso termina en una navegación COMPLETA del navegador (integración, 2026-12-19).
//
// Con Next 15.5, una Server Action que hace `redirect()` (sobre todo a la misma página, tras escribir la
// cookie del carrito) a veces deja el router colgado: la respuesta llega entera, pero la página no se
// actualiza y el botón se queda en «Comprobando…». Lo vieron también las áreas del panel (NOTAS.md, punto 53).
// Aquí se captura la redirección de la acción y se hace `window.location.assign`, como en el acceso.
import type { FormHTMLAttributes, ReactNode } from 'react';

/** Destino de un error de redirección de Next (`NEXT_REDIRECT;tipo;url;estado;`), solo rutas internas. */
export function redirectTargetOf(error: unknown): string | null {
  if (typeof error !== 'object' || error === null) return null;
  const digest = (error as { digest?: unknown }).digest;
  if (typeof digest !== 'string' || !digest.startsWith('NEXT_REDIRECT;')) return null;
  const url = digest.split(';').slice(2, -2).join(';');
  return url.startsWith('/') && !url.startsWith('//') ? url : null;
}

/** Envuelve una Server Action: si redirige, el navegador carga la página de destino entera. */
export function withHardRedirect<A extends unknown[], R>(fn: (...args: A) => Promise<R>, fallback: (...args: A) => R): (...args: A) => Promise<R> {
  return async (...args: A) => {
    try {
      const result = await fn(...args);
      // Con el rebote de /comprar/ir/ (lib/checkoutBounce.ts) Next resuelve la acción sin valor y carga él la
      // página entera: se mantiene el estado anterior para no pintar el formulario sin estado mientras tanto.
      return result === undefined ? fallback(...args) : result;
    } catch (error) {
      const to = redirectTargetOf(error);
      if (!to) throw error;
      window.location.assign(to);
      return fallback(...args);
    }
  };
}

/** `<form>` para las Server Actions sin estado (`(form) => Promise<void>`) de la compra. */
export function CheckoutForm({ action, children, ...rest }: { action: (form: FormData) => Promise<void>; children: ReactNode } & Omit<FormHTMLAttributes<HTMLFormElement>, 'action' | 'children'>) {
  return (
    <form {...rest} action={withHardRedirect(action, () => undefined)}>
      {children}
    </form>
  );
}
