'use server';
import { z } from 'zod';
import { findAccountById } from '../../auth/accounts';
import { revokeOtherSessions } from '../../auth/session';
import { beginTotpEnrolment, confirmTotpEnrolment, disableTotp, generateRecoveryCodes, verifySecondFactor } from '../../auth/totp';
import { billing } from '../../providers';
import { runAction } from '../run';
import { CuentaError } from '../services';
import { markCurrentSessionMfa, revokeOwnSession } from '../sessions';
import type { ActionState } from '../state';
import { actionContextOrNull, SESSION_EXPIRED } from './context';

// Server Actions de Mi cuenta › Seguridad: contraseña (la de WHMCS), verificación en dos pasos y sesiones.
// Usa las funciones de server/auth (área «base»): beginTotpEnrolment, confirmTotpEnrolment, disableTotp,
// generateRecoveryCodes, verifySecondFactor y revokeOtherSessions.

const codeSchema = z.string().trim().min(6, 'Escribe el código.').max(20);

/**
 * La contraseña es la de WHMCS y su API no permite fijarla (UpdateClient ya no la admite en WHMCS 8 y
 * UpdateUser no tiene ese campo): se pide a WHMCS su email de cambio de contraseña (`ResetPassword`).
 */
export async function sendPasswordChangeEmailAction(_prev: ActionState): Promise<ActionState> {
  const ctx = await actionContextOrNull();
  if (!ctx) return SESSION_EXPIRED;
  return runAction(ctx, { action: 'cuenta.contrasena.email', targetType: 'account', targetId: ctx.clientId, limit: 'passwordReset' }, async () => {
    await billing().sendPasswordReset(ctx.email);
    return { message: 'Te hemos enviado un email con el enlace para cambiar la contraseña. Caduca en unas horas.' };
  });
}

export type TotpSetup = { qrSvg: string; formattedSecret: string };

export async function startTotpAction(_prev: ActionState<TotpSetup>): Promise<ActionState<TotpSetup>> {
  const ctx = await actionContextOrNull();
  if (!ctx) return SESSION_EXPIRED;
  return runAction<TotpSetup>(ctx, { action: 'cuenta.2fa.empezar', targetType: 'account', targetId: ctx.accountId, sensitive: true, limit: 'sensitive' }, async () => {
    if (ctx.totpEnabled) throw new CuentaError('La verificación en dos pasos ya está activada.');
    const setup = await beginTotpEnrolment(ctx.accountId, ctx.email);
    return { message: 'Escanea el código con tu aplicación y escribe el código que te muestre.', data: setup };
  });
}

export async function confirmTotpAction(_prev: ActionState<{ codes: string[] }>, form: FormData): Promise<ActionState<{ codes: string[] }>> {
  const ctx = await actionContextOrNull();
  if (!ctx) return SESSION_EXPIRED;
  const code = codeSchema.safeParse(form.get('code'));
  if (!code.success) return { status: 'error', message: 'Escribe el código de 6 cifras de tu aplicación.', fieldErrors: { code: 'Escribe el código.' } };
  return runAction<{ codes: string[] }>(ctx, { action: 'cuenta.2fa.activar', targetType: 'account', targetId: ctx.accountId, sensitive: true, limit: 'totpVerify' }, async () => {
    const codes = await confirmTotpEnrolment(ctx.accountId, code.data);
    if (!codes) throw new CuentaError('El código no es correcto o el alta ha caducado (10 minutos). Vuelve a intentarlo.');
    // La sesión actual ya ha demostrado el segundo factor: sin esto, el cliente quedaría fuera al instante.
    await markCurrentSessionMfa(ctx.sessionId, ctx.accountId);
    return { message: 'Verificación en dos pasos activada.', data: { codes }, after: { totp: true } };
  });
}

async function assertSecondFactor(accountId: string, code: string): Promise<void> {
  const account = await findAccountById(accountId);
  if (!account || !(await verifySecondFactor(account, code))) throw new CuentaError('El código no es correcto.');
}

export async function disableTotpAction(_prev: ActionState, form: FormData): Promise<ActionState> {
  const ctx = await actionContextOrNull();
  if (!ctx) return SESSION_EXPIRED;
  const code = codeSchema.safeParse(form.get('code'));
  if (!code.success) return { status: 'error', message: 'Escribe un código de la aplicación o uno de recuperación.', fieldErrors: { code: 'Escribe el código.' } };
  return runAction(ctx, { action: 'cuenta.2fa.desactivar', targetType: 'account', targetId: ctx.accountId, sensitive: true, limit: 'totpVerify' }, async () => {
    if (!ctx.totpEnabled) throw new CuentaError('La verificación en dos pasos no está activada.');
    await assertSecondFactor(ctx.accountId, code.data);
    await disableTotp(ctx.accountId);
    return { message: 'Verificación en dos pasos desactivada.', before: { totp: true }, after: { totp: false } };
  });
}

export async function regenerateRecoveryCodesAction(_prev: ActionState<{ codes: string[] }>, form: FormData): Promise<ActionState<{ codes: string[] }>> {
  const ctx = await actionContextOrNull();
  if (!ctx) return SESSION_EXPIRED;
  const code = codeSchema.safeParse(form.get('code'));
  if (!code.success) return { status: 'error', message: 'Escribe un código de la aplicación.', fieldErrors: { code: 'Escribe el código.' } };
  return runAction<{ codes: string[] }>(ctx, { action: 'cuenta.2fa.codigos', targetType: 'account', targetId: ctx.accountId, sensitive: true, limit: 'totpVerify' }, async () => {
    if (!ctx.totpEnabled) throw new CuentaError('La verificación en dos pasos no está activada.');
    await assertSecondFactor(ctx.accountId, code.data);
    const codes = await generateRecoveryCodes(ctx.accountId);
    return { message: 'Códigos nuevos generados. Los anteriores ya no valen.', data: { codes } };
  });
}

export async function revokeSessionAction(_prev: ActionState, form: FormData): Promise<ActionState> {
  const ctx = await actionContextOrNull();
  if (!ctx) return SESSION_EXPIRED;
  const id = z.string().uuid().safeParse(form.get('sessionId'));
  if (!id.success) return { status: 'error', message: 'No encontramos esa sesión.' };
  return runAction(ctx, { action: 'cuenta.sesion.cerrar', targetType: 'session', targetId: id.data, limit: 'sensitive' }, async () => {
    // Solo cierra sesiones de ESTA cuenta (la consulta filtra por account_id).
    if (!(await revokeOwnSession(ctx.accountId, id.data, ctx.sessionId))) throw new CuentaError('Esa sesión ya no está abierta.');
    return { message: 'Sesión cerrada.' };
  });
}

export async function revokeOtherSessionsAction(_prev: ActionState): Promise<ActionState> {
  const ctx = await actionContextOrNull();
  if (!ctx) return SESSION_EXPIRED;
  return runAction(ctx, { action: 'cuenta.sesion.cerrar_otras', targetType: 'account', targetId: ctx.accountId, sensitive: true, limit: 'sensitive' }, async () => {
    await revokeOtherSessions(ctx.accountId, ctx.sessionId);
    return { message: 'Hemos cerrado la sesión en todos los demás dispositivos.' };
  });
}
