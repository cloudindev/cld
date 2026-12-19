import 'server-only';
import { and, eq, isNull } from 'drizzle-orm';
import { accounts, db, recoveryCodes, sessions } from '../db';
import type { Account } from './session';

/**
 * Cuenta local enlazada a un cliente de WHMCS. Se crea en el primer acceso (o en el alta) y guarda solo
 * lo imprescindible: el id de cliente, el email con el que se valida y el 2FA del panel.
 * `source` separa las cuentas del WHMCS real de las del simulado: nunca se mezclan.
 */
export async function linkAccount(input: { source: 'whmcs' | 'mock'; whmcsClientId: number; whmcsUserId: number | null; email: string; displayName?: string | null }): Promise<Account> {
  const email = input.email.trim().toLowerCase();
  const byClient = await db().select().from(accounts).where(and(eq(accounts.source, input.source), eq(accounts.whmcsClientId, input.whmcsClientId))).limit(1);
  const existing = byClient[0] ?? (await db().select().from(accounts).where(and(eq(accounts.source, input.source), eq(accounts.email, email))).limit(1))[0];
  if (existing) {
    // Si el email ya lo usa OTRA cuenta (cambio de email en WHMCS), esa otra se queda con un marcador.
    if (existing.email !== email) {
      await db().update(accounts).set({ email: `${existing.id}@reasignado.invalid` }).where(and(eq(accounts.source, input.source), eq(accounts.email, email)));
    }
    // Otra PERSONA (otro usuario de WHMCS, p. ej. el titular ha cambiado): el 2FA y las sesiones abiertas
    // eran de la anterior. Se quitan antes de entregarle la cuenta local. Revisión de seguridad 2026-12-19.
    const otherPerson = identityChanged(existing.whmcsUserId, input.whmcsUserId);
    const updated = await db()
      .update(accounts)
      .set({
        whmcsClientId: input.whmcsClientId,
        whmcsUserId: input.whmcsUserId,
        email,
        displayName: input.displayName ?? existing.displayName,
        updatedAt: new Date(),
        ...(otherPerson ? { totpSecretEnc: null, totpEnabledAt: null } : {}),
      })
      .where(eq(accounts.id, existing.id))
      .returning();
    if (otherPerson) {
      await db().update(recoveryCodes).set({ usedAt: new Date() }).where(and(eq(recoveryCodes.accountId, existing.id), isNull(recoveryCodes.usedAt)));
      await db().update(sessions).set({ revokedAt: new Date() }).where(and(eq(sessions.accountId, existing.id), isNull(sessions.revokedAt)));
    }
    return updated[0]!;
  }
  const inserted = await db()
    .insert(accounts)
    .values({ source: input.source, whmcsClientId: input.whmcsClientId, whmcsUserId: input.whmcsUserId, email, displayName: input.displayName ?? null })
    .returning();
  return inserted[0]!;
}

/** ¿La cuenta local pasa a otra persona? Solo si los dos ids de usuario de WHMCS se conocen y difieren. */
export function identityChanged(previous: number | null, next: number | null): boolean {
  return previous !== null && next !== null && previous !== next;
}

export async function findAccountById(id: string): Promise<Account | null> {
  const rows = await db().select().from(accounts).where(eq(accounts.id, id)).limit(1);
  return rows[0] ?? null;
}
