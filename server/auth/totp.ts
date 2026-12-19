import 'server-only';
import { and, eq, isNull } from 'drizzle-orm';
import { cookies } from 'next/headers';
import { authenticator } from 'otplib';
import { toString as qrToString } from 'qrcode';
import { decryptSecret, encryptSecret, randomBase32, readSignedCookieValue, sha256, signCookieValue } from '../crypto';
import { accounts, db, recoveryCodes } from '../db';
import { env, requireEnv } from '../env';
import { cookieBase, TOTP_SETUP_COOKIE } from './cookies';
import { verifyTotpCode } from './totp-core';
import { enforceRateLimit } from '../security/limits';
import { RateLimitedError } from '../security/rate-limit';

/**
 * Segundo factor TOTP opcional (copiado de OLA src/server/auth/totp.ts). El secreto se guarda CIFRADO
 * en `accounts.totp_secret_enc`; los códigos de recuperación, como sha256. La pantalla de seguridad
 * (área «cuenta») usa estas funciones; el reto en el acceso está en /iniciar-sesion/verificar/.
 */

export const TOTP_ISSUER = 'Cloudin';
export const RECOVERY_CODE_COUNT = 8;

export async function beginTotpEnrolment(accountId: string, email: string): Promise<{ qrSvg: string; formattedSecret: string }> {
  const secret = randomBase32(20);
  const url = authenticator.keyuri(email, TOTP_ISSUER, secret);
  (await cookies()).set(TOTP_SETUP_COOKIE, signCookieValue(`${accountId}|${secret}`, requireEnv('AUTH_SECRET')), {
    ...cookieBase(env().NODE_ENV === 'production'),
    expires: new Date(Date.now() + 10 * 60_000),
  });
  const qrSvg = await qrToString(url, { type: 'svg', errorCorrectionLevel: 'M', margin: 1, width: 220, color: { dark: '#01213a', light: '#ffffff' } });
  return { qrSvg, formattedSecret: (secret.match(/.{1,4}/g) ?? [secret]).join(' ') };
}

/** Confirma el alta con un primer código; devuelve los códigos de recuperación (se muestran una vez). */
export async function confirmTotpEnrolment(accountId: string, code: string): Promise<string[] | null> {
  const jar = await cookies();
  const raw = jar.get(TOTP_SETUP_COOKIE)?.value;
  const payload = raw ? readSignedCookieValue(raw, requireEnv('AUTH_SECRET')) : null;
  const [owner, secret] = (payload ?? '').split('|');
  if (owner !== accountId || !secret || !verifyTotpCode(secret, code)) return null;
  await db()
    .update(accounts)
    .set({ totpSecretEnc: encryptSecret(secret, requireEnv('AUTH_SECRET')), totpEnabledAt: new Date(), updatedAt: new Date() })
    .where(eq(accounts.id, accountId));
  jar.delete(TOTP_SETUP_COOKIE);
  return generateRecoveryCodes(accountId);
}

export async function disableTotp(accountId: string): Promise<void> {
  await db().update(accounts).set({ totpSecretEnc: null, totpEnabledAt: null, updatedAt: new Date() }).where(eq(accounts.id, accountId));
  await db().update(recoveryCodes).set({ usedAt: new Date() }).where(and(eq(recoveryCodes.accountId, accountId), isNull(recoveryCodes.usedAt)));
}

export async function generateRecoveryCodes(accountId: string): Promise<string[]> {
  await db().update(recoveryCodes).set({ usedAt: new Date() }).where(and(eq(recoveryCodes.accountId, accountId), isNull(recoveryCodes.usedAt)));
  const codes: string[] = [];
  while (codes.length < RECOVERY_CODE_COUNT) {
    const raw = randomBase32(10).toLowerCase().slice(0, 10);
    const display = `${raw.slice(0, 5)}-${raw.slice(5)}`;
    if (!codes.includes(display)) codes.push(display);
  }
  await db().insert(recoveryCodes).values(codes.map(c => ({ accountId, codeHash: sha256(c) })));
  return codes;
}

/**
 * Un código TOTP correcto vale UNA vez: quien lo vea (por encima del hombro, un registro de pulsaciones…)
 * no puede reutilizarlo en los ~90 s que sigue siendo válido. Se apunta como «límite» de 1 uso por cuenta y
 * código en la tabla de límites (sin migración). Revisión de seguridad 2026-12-19.
 */
async function claimTotpCode(accountId: string, code: string): Promise<boolean> {
  try {
    await enforceRateLimit('totpReplay', `${accountId}|${code.replace(/\s/g, '')}`);
    return true;
  } catch (error) {
    if (error instanceof RateLimitedError) return false;
    throw error;
  }
}

/** Acepta un código TOTP o uno de recuperación (de un solo uso). */
export async function verifySecondFactor(account: { id: string; totpSecretEnc: string | null }, code: string): Promise<boolean> {
  if (!account.totpSecretEnc) return false;
  const secret = decryptSecret(account.totpSecretEnc, requireEnv('AUTH_SECRET'));
  if (secret && verifyTotpCode(secret, code)) return claimTotpCode(account.id, code);
  const normalized = code.trim().toLowerCase();
  if (!/^[a-z2-7]{5}-[a-z2-7]{5}$/.test(normalized)) return false;
  const used = await db()
    .update(recoveryCodes)
    .set({ usedAt: new Date() })
    .where(and(eq(recoveryCodes.accountId, account.id), eq(recoveryCodes.codeHash, sha256(normalized)), isNull(recoveryCodes.usedAt)))
    .returning({ id: recoveryCodes.id });
  return used.length > 0;
}
