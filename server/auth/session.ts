import 'server-only';
import { and, eq, gt, isNull } from 'drizzle-orm';
import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { cache } from 'react';
import { randomToken, readSignedCookieValue, sha256, signCookieValue } from '../crypto';
import { accounts, db, sessions } from '../db';
import { env, requireEnv } from '../env';
import type { RequestMeta } from '../security/request';
import { cookieBase, HINT_COOKIE, PENDING_MFA_COOKIE, SESSION_COOKIE } from './cookies';
import { safeNext } from './next';

export { safeNext };

/**
 * Sesiones en base de datos (copiado de OLA src/server/auth/session.ts y adaptado): la cookie lleva un
 * token aleatorio opaco y solo se guarda su sha256, así que una sesión se revoca al instante.
 *
 *  - «Recordarme»: 30 días. Sin marcar: cookie de sesión del navegador y 12 h en la base de datos.
 *  - El segundo factor (TOTP) se marca en la fila de la sesión (`mfa_verified_at`).
 *  - `reauth_at` guarda la última confirmación de identidad para acciones sensibles.
 */

const DAY = 86_400_000;
export const REMEMBER_TTL_MS = 30 * DAY;
export const SHORT_TTL_MS = 12 * 60 * 60_000;
const PENDING_MFA_TTL_MS = 10 * 60_000;

export type Account = typeof accounts.$inferSelect;
export type SessionRow = typeof sessions.$inferSelect;

export interface CurrentSession {
  account: Account;
  session: SessionRow;
}

function production(): boolean {
  return env().NODE_ENV === 'production';
}

/** Sesión actual o null (una sola consulta por petición gracias a `cache`). Nunca lanza. */
export const currentSession = cache(async (): Promise<CurrentSession | null> => {
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  if (!token || token.length > 100) return null;
  try {
    const rows = await db()
      .select({ account: accounts, session: sessions })
      .from(sessions)
      .innerJoin(accounts, eq(accounts.id, sessions.accountId))
      .where(and(eq(sessions.tokenHash, sha256(token)), isNull(sessions.revokedAt), gt(sessions.expiresAt, new Date())))
      .limit(1);
    const row = rows[0];
    if (!row || row.account.disabledAt) return null;
    // Si la cuenta tiene 2FA, la sesión solo vale cuando ha pasado el segundo factor.
    if (row.account.totpSecretEnc && !row.session.mfaVerifiedAt) return null;
    return row;
  } catch {
    return null;
  }
});

/** Crea la sesión y pone las cookies. Solo desde Server Actions o Route Handlers. */
export async function createSession(accountId: string, meta: RequestMeta, options: { remember: boolean; mfaVerified: boolean }): Promise<{ sessionId: string }> {
  const token = randomToken();
  const expiresAt = new Date(Date.now() + (options.remember ? REMEMBER_TTL_MS : SHORT_TTL_MS));
  const inserted = await db()
    .insert(sessions)
    .values({
      accountId,
      tokenHash: sha256(token),
      expiresAt,
      ip: meta.ip,
      userAgent: meta.userAgent,
      mfaVerifiedAt: options.mfaVerified ? new Date() : null,
      // Acabar de escribir la contraseña cuenta como confirmación reciente.
      reauthAt: new Date(),
    })
    .returning({ id: sessions.id });
  await db().update(accounts).set({ lastLoginAt: new Date() }).where(eq(accounts.id, accountId));
  const jar = await cookies();
  const base = cookieBase(production());
  jar.set(SESSION_COOKIE, token, options.remember ? { ...base, expires: expiresAt } : base);
  jar.set(HINT_COOKIE, '1', options.remember ? { ...base, httpOnly: false, expires: expiresAt } : { ...base, httpOnly: false });
  jar.delete(PENDING_MFA_COOKIE);
  return { sessionId: inserted[0]?.id ?? '' };
}

/** Revoca la sesión actual y borra sus cookies. */
export async function destroySession(): Promise<void> {
  const jar = await cookies();
  const token = jar.get(SESSION_COOKIE)?.value;
  if (token) {
    await db()
      .update(sessions)
      .set({ revokedAt: new Date() })
      .where(and(eq(sessions.tokenHash, sha256(token)), isNull(sessions.revokedAt)))
      .catch(() => undefined);
  }
  jar.delete(SESSION_COOKIE);
  jar.delete(HINT_COOKIE);
  jar.delete(PENDING_MFA_COOKIE);
}

/** Revoca todas las sesiones de una cuenta (cambio de contraseña, desactivar 2FA…), menos la indicada. */
export async function revokeOtherSessions(accountId: string, keepSessionId?: string): Promise<void> {
  const live = await db().select({ id: sessions.id }).from(sessions).where(and(eq(sessions.accountId, accountId), isNull(sessions.revokedAt)));
  for (const s of live) {
    if (s.id !== keepSessionId) await db().update(sessions).set({ revokedAt: new Date() }).where(eq(sessions.id, s.id));
  }
}

export async function markReauthenticated(sessionId: string): Promise<void> {
  await db().update(sessions).set({ reauthAt: new Date() }).where(eq(sessions.id, sessionId));
}

// ─── segundo factor pendiente ───────────────────────────────────────────────

export async function setPendingMfa(accountId: string, next: string, remember: boolean): Promise<void> {
  const value = signCookieValue(`${accountId}|${remember ? 1 : 0}|${next}`, requireEnv('AUTH_SECRET'));
  (await cookies()).set(PENDING_MFA_COOKIE, value, { ...cookieBase(production()), expires: new Date(Date.now() + PENDING_MFA_TTL_MS) });
}

export async function readPendingMfa(): Promise<{ accountId: string; remember: boolean; next: string } | null> {
  const raw = (await cookies()).get(PENDING_MFA_COOKIE)?.value;
  if (!raw) return null;
  const payload = readSignedCookieValue(raw, requireEnv('AUTH_SECRET'));
  if (!payload) return null;
  const [accountId = '', remember = '0', ...rest] = payload.split('|');
  return accountId ? { accountId, remember: remember === '1', next: rest.join('|') || '/panel/' } : null;
}

/** Para páginas: la sesión o redirección al acceso. */
export async function requireSession(nextPath = '/panel/'): Promise<CurrentSession> {
  const s = await currentSession();
  if (!s) redirect(`/iniciar-sesion/?next=${encodeURIComponent(safeNext(nextPath))}`);
  return s;
}
