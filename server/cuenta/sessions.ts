import 'server-only';
import { and, count, desc, eq, gt, isNull } from 'drizzle-orm';
import { db, recoveryCodes, sessions } from '../db';

/**
 * Sesiones de la cuenta (pantalla Mi cuenta › Seguridad). Solo las de la cuenta del contexto: toda consulta
 * filtra por `account_id`, así que una sesión ajena ni se ve ni se puede cerrar.
 */

export interface SessionView {
  id: string;
  createdAt: Date;
  lastSeenAt: Date;
  expiresAt: Date;
  ip: string | null;
  userAgent: string | null;
  mfaVerified: boolean;
  current: boolean;
}

export async function listLiveSessions(accountId: string, currentSessionId: string): Promise<SessionView[]> {
  const rows = await db()
    .select()
    .from(sessions)
    .where(and(eq(sessions.accountId, accountId), isNull(sessions.revokedAt), gt(sessions.expiresAt, new Date())))
    .orderBy(desc(sessions.createdAt))
    .limit(50);
  return rows.map(r => ({
    id: r.id,
    createdAt: r.createdAt,
    lastSeenAt: r.lastSeenAt,
    expiresAt: r.expiresAt,
    ip: r.ip,
    userAgent: r.userAgent,
    mfaVerified: !!r.mfaVerifiedAt,
    current: r.id === currentSessionId,
  }));
}

/** Cierra UNA sesión de la cuenta (no la actual: para esa está «Cerrar sesión»). Devuelve si existía. */
export async function revokeOwnSession(accountId: string, sessionId: string, currentSessionId: string): Promise<boolean> {
  if (sessionId === currentSessionId) return false;
  const r = await db()
    .update(sessions)
    .set({ revokedAt: new Date() })
    .where(and(eq(sessions.id, sessionId), eq(sessions.accountId, accountId), isNull(sessions.revokedAt)))
    .returning({ id: sessions.id });
  return r.length > 0;
}

/** Al activar el 2FA, la sesión actual cuenta como verificada (si no, el cliente quedaría fuera al instante). */
export async function markCurrentSessionMfa(sessionId: string, accountId: string): Promise<void> {
  await db().update(sessions).set({ mfaVerifiedAt: new Date() }).where(and(eq(sessions.id, sessionId), eq(sessions.accountId, accountId)));
}

export async function remainingRecoveryCodes(accountId: string): Promise<number> {
  const r = await db().select({ n: count() }).from(recoveryCodes).where(and(eq(recoveryCodes.accountId, accountId), isNull(recoveryCodes.usedAt)));
  return Number(r[0]?.n ?? 0);
}
