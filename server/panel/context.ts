import 'server-only';
import { redirect } from 'next/navigation';
import { cache } from 'react';
import { currentSession, destroySession, safeNext } from '../auth/session';
import { billing } from '../providers';

/**
 * Contexto del panel: sesión → cuenta local → id de cliente de WHMCS. Es lo PRIMERO que hace cualquier
 * página, Server Action o Route Handler de /panel. El `clientId` sale SIEMPRE de aquí, nunca de la URL,
 * de un formulario ni de una cookie que no sea la sesión.
 */
export interface PanelContext {
  accountId: string;
  sessionId: string;
  clientId: number;
  whmcsUserId: number | null;
  email: string;
  displayName: string | null;
  source: 'whmcs' | 'mock';
  totpEnabled: boolean;
  /** Última confirmación de identidad (contraseña o 2FA). */
  reauthAt: Date | null;
}

export const panelContext = cache(async (): Promise<PanelContext | null> => {
  const s = await currentSession();
  if (!s) return null;
  // Una cuenta del simulado no vale con el WHMCS real ni al revés (p. ej. si cambia USE_MOCK_PROVIDERS).
  if (s.account.source !== billing().source) return null;
  return {
    accountId: s.account.id,
    sessionId: s.session.id,
    clientId: s.account.whmcsClientId,
    whmcsUserId: s.account.whmcsUserId,
    email: s.account.email,
    displayName: s.account.displayName,
    source: s.account.source,
    totpEnabled: !!s.account.totpSecretEnc,
    reauthAt: s.session.reauthAt,
  };
});

/** Para páginas y layouts: el contexto o redirección a /iniciar-sesion/. */
export async function requirePanelContext(nextPath = '/panel/'): Promise<PanelContext> {
  const ctx = await panelContext();
  if (!ctx) redirect(`/iniciar-sesion/?next=${encodeURIComponent(safeNext(nextPath))}`);
  return ctx;
}

export class UnauthenticatedError extends Error {
  constructor() {
    super('sin sesión');
    this.name = 'UnauthenticatedError';
  }
}

/** Para Server Actions y Route Handlers: el contexto o `UnauthenticatedError` (no redirige). */
export async function requireActionContext(): Promise<PanelContext> {
  const ctx = await panelContext();
  if (!ctx) throw new UnauthenticatedError();
  return ctx;
}

export { destroySession };
