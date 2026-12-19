import 'server-only';
import { panelContext, type PanelContext } from '../../panel/context';

/** Contexto para una Server Action del área, o null si la sesión ha caducado (el formulario lo dice). */
export async function actionContextOrNull(): Promise<PanelContext | null> {
  return panelContext();
}

export const SESSION_EXPIRED = { status: 'error', message: 'Tu sesión ha caducado. Vuelve a iniciar sesión.' } as const;
