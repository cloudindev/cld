// Rebote de las redirecciones de las Server Actions de la compra (NOTAS.md, punto 60).
//
// Si una Server Action redirige a una PÁGINA de la web, Next pide esa página en el servidor y la manda en la
// respuesta de la acción, y el navegador la empieza a pintar mientras llega. La compra, además, carga la
// página entera (`withHardRedirect`): Firefox corta esa descarga a medias y Next enseña un instante
// «Application error: a client-side exception has occurred». Pasa en todos los pasos, sobre todo en
// /comprar/dominio/, que tarda segundos en llegar entera (disponibilidad de los dominios).
// Redirigiendo a /comprar/ir/ (una ruta, no una página), la respuesta de la acción va vacía y Next hace él
// mismo la navegación completa; /comprar/ir/ manda al destino con un 303.

export const CHECKOUT_BOUNCE = '/comprar/ir/';

/** La ruta si es interna de esta web (`/algo`); si no, null. Evita redirecciones abiertas. */
export function safeInternalPath(to: unknown): string | null {
  if (typeof to !== 'string' || !to.startsWith('/') || to.startsWith('//') || /[\\\s]/.test(to)) return null;
  try {
    const base = 'http://cloudin.invalid';
    return new URL(to, base).origin === base ? to : null;
  } catch {
    return null;
  }
}

/** Ruta de rebote hacia `to` (interna). */
export function bouncePath(to: string): string {
  return `${CHECKOUT_BOUNCE}?a=${encodeURIComponent(to)}`;
}
