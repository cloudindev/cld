/** Destino seguro tras el acceso: solo rutas propias del panel o de la compra (nada de redirecciones abiertas). */
export function safeNext(next: string | null | undefined, fallback = '/panel/'): string {
  if (!next) return fallback;
  if (!/^\/(panel|comprar)(\/|$)/.test(next)) return fallback;
  if (next.includes('//') || next.includes('\\') || /[\u0000-\u001f]/.test(next)) return fallback;
  return next;
}
