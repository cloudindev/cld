import 'server-only';
import { audit } from '../audit';
import { log } from '../log';
import { billing } from '../providers';
import { isProviderError } from '../providers/errors';
import { clearRateLimit, enforceRateLimit } from '../security/limits';
import { RateLimitedError } from '../security/rate-limit';
import { requestMeta } from '../security/request';
import { toWhmcsPhone } from '../validation/es';
import { findAccountById, linkAccount } from './accounts';
import { fieldErrors, loginSchema, recoverSchema, registerSchema, totpSchema } from './schemas';
import { createSession, readPendingMfa, safeNext, setPendingMfa } from './session';
import { verifySecondFactor } from './totp';

/**
 * Flujos de acceso (los llaman las Server Actions de /iniciar-sesion/, /registro/ y /recuperar/).
 * Devuelven un resultado; la redirección la hace la acción. Los mensajes al cliente son genéricos para no
 * revelar si un email existe.
 */

export const WHMCS_CLIENT_AREA = 'https://panel.cloudin.pro';

export type FlowResult =
  | { kind: 'redirect'; to: string }
  | { kind: 'error'; message: string; fieldErrors?: Record<string, string>; fallbackLink?: { label: string; href: string } }
  | { kind: 'done'; message: string };

const GENERIC_LOGIN_ERROR = 'El correo o la contraseña no son correctos.';
const UNAVAILABLE = 'El acceso no está disponible en este momento. Inténtalo de nuevo en unos minutos.';

export async function loginFlow(raw: unknown): Promise<FlowResult> {
  const parsed = loginSchema.safeParse(raw);
  if (!parsed.success) return { kind: 'error', message: 'Revisa los datos del formulario.', fieldErrors: fieldErrors(parsed.error) };
  const { email, password, remember } = parsed.data;
  const next = safeNext(parsed.data.next);
  const meta = await requestMeta();
  try {
    await enforceRateLimit('loginIp', meta.ip ?? 'sin-ip');
    await enforceRateLimit('login', `${meta.ip ?? 'sin-ip'}|${email}`);
    // Por cuenta, venga de la IP que venga (contraseñas probadas desde muchas IPs contra un mismo correo).
    await enforceRateLimit('loginAccount', email);
  } catch (error) {
    if (error instanceof RateLimitedError) return { kind: 'error', message: error.customerMessage };
    throw error;
  }

  const b = billing();
  let validated;
  try {
    validated = await b.validateLogin(email, password);
  } catch (error) {
    log.warn('auth.login_provider_error', { kind: isProviderError(error) ? error.kind : 'unknown' });
    if (isProviderError(error) && (error.kind === 'permission_denied' || error.kind === 'not_configured')) {
      return {
        kind: 'error',
        message: 'El acceso desde la web todavía se está activando. Mientras tanto, entra desde el panel de clientes.',
        fallbackLink: { label: 'Ir al panel de clientes', href: `${WHMCS_CLIENT_AREA}/index.php?rp=/login` },
      };
    }
    return { kind: 'error', message: UNAVAILABLE };
  }
  if (!validated) {
    await audit({ action: 'auth.login', result: 'failure', detail: 'credenciales' });
    return { kind: 'error', message: GENERIC_LOGIN_ERROR };
  }

  let clientId: number | null = null;
  let invitedOnly = false;
  try {
    const links = await b.clientsForUser({ userId: validated.userId, email });
    // Solo el TITULAR entra en el panel: un usuario invitado en WHMCS 8 tiene permisos limitados (p. ej.
    // solo tickets) que el panel no sabe aplicar; con `links[0]` tenía acceso total y se quedaba con la
    // cuenta local (y el 2FA) del titular. Revisión de seguridad 2026-12-19.
    clientId = links.find(l => l.isOwner)?.clientId ?? null;
    invitedOnly = clientId === null && links.length > 0;
  } catch (error) {
    log.warn('auth.login_clients_error', { kind: isProviderError(error) ? error.kind : 'unknown' });
    return { kind: 'error', message: UNAVAILABLE };
  }
  if (clientId === null) {
    await audit({ action: 'auth.login', result: 'failure', detail: invitedOnly ? 'usuario invitado, no titular' : 'usuario sin cliente' });
    if (invitedOnly) {
      return {
        kind: 'error',
        message: 'Tu usuario tiene acceso a la cuenta de otro titular. De momento este panel solo admite al titular de la cuenta: entra desde el panel de clientes.',
        fallbackLink: { label: 'Ir al panel de clientes', href: `${WHMCS_CLIENT_AREA}/index.php?rp=/login` },
      };
    }
    return { kind: 'error', message: 'Tu usuario no tiene ninguna cuenta de cliente. Escríbenos y lo revisamos.' };
  }

  const account = await linkAccount({ source: b.source, whmcsClientId: clientId, whmcsUserId: validated.userId, email });
  await clearRateLimit('login', `${meta.ip ?? 'sin-ip'}|${email}`);
  if (account.disabledAt) return { kind: 'error', message: 'Esta cuenta está desactivada. Escríbenos y lo revisamos.' };
  // 2FA de WHMCS: el panel no puede comprobar ese código, así que sin el 2FA propio del panel no se entra
  // solo con la contraseña (sería saltarse la verificación que el cliente activó). Revisión 2026-12-19.
  if (validated.twoFactorEnabled && !account.totpSecretEnc) {
    await audit({ accountId: account.id, whmcsClientId: clientId, action: 'auth.login', result: 'denied', detail: '2FA de WHMCS sin 2FA del panel' });
    return {
      kind: 'error',
      message: 'Tienes activada la verificación en dos pasos en el panel de clientes y aquí todavía no podemos comprobar ese código. Entra desde el panel de clientes o, si quieres usar este panel, desactívala allí, entra aquí y actívala en Mi cuenta › Seguridad.',
      fallbackLink: { label: 'Ir al panel de clientes', href: `${WHMCS_CLIENT_AREA}/index.php?rp=/login` },
    };
  }
  if (account.totpSecretEnc) {
    await setPendingMfa(account.id, next, remember);
    await audit({ accountId: account.id, whmcsClientId: clientId, action: 'auth.login.password', result: 'success', detail: 'falta 2FA' });
    return { kind: 'redirect', to: '/iniciar-sesion/verificar/' };
  }
  await createSession(account.id, meta, { remember, mfaVerified: false });
  await audit({ accountId: account.id, whmcsClientId: clientId, action: 'auth.login', result: 'success' });
  return { kind: 'redirect', to: next };
}

export async function verifyTotpFlow(raw: unknown): Promise<FlowResult> {
  const pending = await readPendingMfa();
  if (!pending) return { kind: 'redirect', to: '/iniciar-sesion/' };
  const parsed = totpSchema.safeParse(raw);
  if (!parsed.success) return { kind: 'error', message: 'Escribe el código de 6 cifras o un código de recuperación.' };
  try {
    await enforceRateLimit('totpVerify', pending.accountId);
  } catch (error) {
    if (error instanceof RateLimitedError) return { kind: 'error', message: error.customerMessage };
    throw error;
  }
  const account = await findAccountById(pending.accountId);
  if (!account) return { kind: 'redirect', to: '/iniciar-sesion/' };
  const ok = await verifySecondFactor(account, parsed.data.code);
  await audit({ accountId: account.id, whmcsClientId: account.whmcsClientId, action: 'auth.login.2fa', result: ok ? 'success' : 'failure' });
  if (!ok) return { kind: 'error', message: 'El código no es correcto o ha caducado.' };
  await createSession(account.id, await requestMeta(), { remember: pending.remember, mfaVerified: true });
  return { kind: 'redirect', to: safeNext(pending.next) };
}

export async function registerFlow(raw: unknown): Promise<FlowResult> {
  const parsed = registerSchema.safeParse(raw);
  if (!parsed.success) return { kind: 'error', message: 'Revisa los campos marcados.', fieldErrors: fieldErrors(parsed.error) };
  const v = parsed.data;
  const meta = await requestMeta();
  try {
    await enforceRateLimit('register', meta.ip ?? 'sin-ip');
  } catch (error) {
    if (error instanceof RateLimitedError) return { kind: 'error', message: error.customerMessage };
    throw error;
  }
  const b = billing();
  if (!b.writeEnabled) {
    return {
      kind: 'error',
      message: 'El alta de clientes desde la web todavía no está activa. Mientras tanto puedes crear tu cuenta en el panel de clientes.',
      fallbackLink: { label: 'Crear la cuenta en el panel de clientes', href: `${WHMCS_CLIENT_AREA}/register.php` },
    };
  }
  try {
    if ((await b.findClientIdByEmail(v.email)) !== null) {
      return { kind: 'error', message: 'Ya hay una cuenta con ese correo. Inicia sesión o recupera tu contraseña.', fieldErrors: { email: 'Ya existe una cuenta con este correo' } };
    }
    const { clientId, userId } = await b.addClient({
      firstName: v.firstName,
      lastName: v.lastName,
      companyName: v.companyName,
      email: v.email,
      address1: v.address1,
      address2: null,
      city: v.city,
      state: v.state,
      postcode: v.postcode,
      country: v.country,
      phoneNumber: toWhmcsPhone(v.phone),
      taxId: v.taxId,
      password: v.password,
      clientIp: meta.ip ?? undefined,
      marketingOptIn: v.marketingOptIn,
    });
    const account = await linkAccount({ source: b.source, whmcsClientId: clientId, whmcsUserId: userId, email: v.email, displayName: v.firstName });
    await createSession(account.id, meta, { remember: false, mfaVerified: false });
    await audit({ accountId: account.id, whmcsClientId: clientId, action: 'auth.register', targetType: 'account', targetId: account.id, result: 'success' });
    return { kind: 'redirect', to: safeNext(v.next) };
  } catch (error) {
    log.warn('auth.register_error', { kind: isProviderError(error) ? error.kind : 'unknown' });
    if (isProviderError(error)) return { kind: 'error', message: error.customerMessage };
    return { kind: 'error', message: UNAVAILABLE };
  }
}

export async function recoverFlow(raw: unknown): Promise<FlowResult> {
  const parsed = recoverSchema.safeParse(raw);
  if (!parsed.success) return { kind: 'error', message: 'Escribe un correo válido.', fieldErrors: fieldErrors(parsed.error) };
  const meta = await requestMeta();
  try {
    await enforceRateLimit('passwordReset', meta.ip ?? 'sin-ip');
  } catch (error) {
    if (error instanceof RateLimitedError) return { kind: 'error', message: error.customerMessage };
    throw error;
  }
  const b = billing();
  if (!b.writeEnabled) {
    return {
      kind: 'error',
      message: 'La recuperación desde la web todavía no está activa. Puedes restablecer tu contraseña desde el panel de clientes.',
      fallbackLink: { label: 'Restablecer en el panel de clientes', href: `${WHMCS_CLIENT_AREA}/index.php?rp=/password/reset` },
    };
  }
  try {
    await b.sendPasswordReset(parsed.data.email);
  } catch (error) {
    // Un email que no existe da error en WHMCS: no se revela.
    log.warn('auth.recover_error', { kind: isProviderError(error) ? error.kind : 'unknown' });
  }
  await audit({ action: 'auth.password_reset_requested', result: 'success' });
  return { kind: 'done', message: 'Si hay una cuenta con ese correo, te hemos enviado un enlace para crear una contraseña nueva. Revisa también la carpeta de spam.' };
}
