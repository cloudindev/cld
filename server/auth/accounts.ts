import 'server-only';
import { and, eq } from 'drizzle-orm';
import { accounts, db } from '../db';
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
    const updated = await db()
      .update(accounts)
      .set({ whmcsClientId: input.whmcsClientId, whmcsUserId: input.whmcsUserId, email, displayName: input.displayName ?? existing.displayName, updatedAt: new Date() })
      .where(eq(accounts.id, existing.id))
      .returning();
    return updated[0]!;
  }
  const inserted = await db()
    .insert(accounts)
    .values({ source: input.source, whmcsClientId: input.whmcsClientId, whmcsUserId: input.whmcsUserId, email, displayName: input.displayName ?? null })
    .returning();
  return inserted[0]!;
}

export async function findAccountById(id: string): Promise<Account | null> {
  const rows = await db().select().from(accounts).where(eq(accounts.id, id)).limit(1);
  return rows[0] ?? null;
}
