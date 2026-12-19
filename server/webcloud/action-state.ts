/**
 * Respuesta de las Server Actions de Web Cloud (la leen los formularios cliente con `useActionState`).
 * Solo tipos y constantes: se puede importar desde componentes cliente.
 */
export interface HostingActionState {
  status: 'idle' | 'ok' | 'error';
  message?: string;
  /** Acción sensible sin confirmación reciente: el formulario lleva a /panel/confirmar/?next=… */
  needsReauth?: boolean;
  /** El interruptor de escritura del proveedor está apagado: se pinta el aviso estándar. */
  writesDisabled?: boolean;
  fieldErrors?: Record<string, string>;
  /** Marca de tiempo: cambia en cada respuesta (el formulario se vacía tras un «ok»). */
  at?: number;
}

export const IDLE_STATE: HostingActionState = { status: 'idle' };

export type HostingAction = (prev: HostingActionState, form: FormData) => Promise<HostingActionState>;
