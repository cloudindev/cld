/**
 * Estado que devuelven las Server Actions del área «cuenta» a sus formularios (componentes de cliente).
 * Sin dependencias de servidor: lo importan los dos lados.
 *
 *  - `ok`: hecho; `message` para el cliente y, si toca, datos para seguir (p. ej. un clientSecret).
 *  - `error`: no se ha hecho; `fieldErrors` por campo.
 *  - `disabled`: el interruptor de escritura o el permiso del proveedor no lo permiten todavía
 *    (se muestra como «todavía no disponible» con «Abrir ticket», nunca como un fallo mudo).
 *  - `reauth`: hace falta confirmar la identidad; el formulario lleva a /panel/confirmar/?next=…
 */
export type ActionState<TData = undefined> =
  | { status: 'idle' }
  | { status: 'ok'; message: string; data?: TData }
  | { status: 'error'; message: string; fieldErrors?: Record<string, string> }
  | { status: 'disabled'; message: string }
  | { status: 'reauth'; message: string };

export const IDLE: ActionState<never> = { status: 'idle' };

export function confirmHref(next: string): string {
  return `/panel/confirmar/?next=${encodeURIComponent(next)}`;
}
