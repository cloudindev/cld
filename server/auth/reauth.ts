import 'server-only';
import { billing } from '../providers';
import type { PanelContext } from '../panel/context';
import { markReauthenticated } from './session';
import { findAccountById } from './accounts';
import { verifySecondFactor } from './totp';
import { enforceRateLimit } from '../security/limits';
import { audit } from '../audit';

/**
 * Confirmación de identidad para acciones sensibles (authcode, contactos del dominio, desbloqueo,
 * servidores DNS, borrar buzones o bases de datos, formas de pago, datos de facturación…).
 *
 * Uso en una Server Action:
 *   const ctx = await requireActionContext();
 *   if (!isRecentlyAuthenticated(ctx)) return { ok: false, needsReauth: true };
 *   …acción… y `audit(...)`.
 * La UI responde a `needsReauth` llevando al cliente a /panel/confirmar/?next=<ruta actual>.
 */
export { assertRecentAuth, isRecentlyAuthenticated, REAUTH_WINDOW_MS, ReauthRequiredError } from './reauth-core';

/** Comprueba la contraseña (WHMCS) o, si la cuenta tiene 2FA, también vale el código. */
export async function reauthenticate(ctx: PanelContext, input: { password?: string; code?: string }): Promise<boolean> {
  await enforceRateLimit('reauth', ctx.accountId);
  let ok = false;
  if (input.code && ctx.totpEnabled) {
    const account = await findAccountById(ctx.accountId);
    ok = !!account && (await verifySecondFactor(account, input.code));
  } else if (input.password) {
    const r = await billing().validateLogin(ctx.email, input.password);
    ok = r !== null && (ctx.whmcsUserId === null || r.userId === ctx.whmcsUserId);
  }
  await audit({ accountId: ctx.accountId, whmcsClientId: ctx.clientId, action: 'auth.reauth', targetType: 'account', targetId: ctx.accountId, result: ok ? 'success' : 'failure' });
  if (ok) await markReauthenticated(ctx.sessionId);
  return ok;
}
