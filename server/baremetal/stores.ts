import 'server-only';
import { and, desc, eq, gt } from 'drizzle-orm';
import { auditLog, db, idempotencyKeys } from '../db';
import { sha256 } from '../crypto';
import { log } from '../log';
import type { PendingCancellation } from './rules';

/**
 * Estado propio del área «baremetal» en la base de datos:
 *  - Solicitudes de cancelación ya enviadas: WHMCS no tiene una acción de API de cliente para listarlas,
 *    así que se leen del registro de auditoría (`baremetal.service.cancel` con resultado `success`). Con el
 *    WHMCS simulado se guardan en memoria, como el resto del simulado.
 *  - Claves de idempotencia (tabla `idempotency_keys`): un doble envío del formulario de cambio de plan o de
 *    cancelación no crea dos pedidos ni dos solicitudes.
 */

export const CANCEL_AUDIT_ACTION = 'baremetal.service.cancel';
const CANCEL_MEMORY_DAYS = 400;

const g = globalThis as unknown as { __cloudinBmCancels?: Map<string, PendingCancellation>; __cloudinBmIdem?: Map<string, unknown> };
const memoryCancels = () => (g.__cloudinBmCancels ??= new Map());
const memoryIdem = () => (g.__cloudinBmIdem ??= new Map());

export async function pendingCancellation(source: 'whmcs' | 'mock', clientId: number, serviceId: number): Promise<PendingCancellation | null> {
  if (source === 'mock') return memoryCancels().get(`${clientId}:${serviceId}`) ?? null;
  try {
    const since = new Date(Date.now() - CANCEL_MEMORY_DAYS * 86_400_000);
    const rows = await db()
      .select({ createdAt: auditLog.createdAt, after: auditLog.after })
      .from(auditLog)
      .where(and(eq(auditLog.action, CANCEL_AUDIT_ACTION), eq(auditLog.whmcsClientId, clientId), eq(auditLog.targetType, 'service'), eq(auditLog.targetId, String(serviceId)), eq(auditLog.result, 'success'), gt(auditLog.createdAt, since)))
      .orderBy(desc(auditLog.createdAt))
      .limit(1);
    const row = rows[0];
    if (!row) return null;
    const after = row.after as { type?: unknown } | null;
    return { requestedAt: row.createdAt.toISOString(), type: after?.type === 'Immediate' ? 'Immediate' : 'End of Billing Period' };
  } catch (error) {
    log.warn('baremetal.cancel_lookup_failed', { error: error instanceof Error ? error.name : 'error' });
    return null;
  }
}

/** Solo para el simulado: el real queda en el registro de auditoría. */
export function rememberMockCancellation(clientId: number, serviceId: number, value: PendingCancellation): void {
  memoryCancels().set(`${clientId}:${serviceId}`, value);
}

// ─── idempotencia ───────────────────────────────────────────────────────────

export type IdempotencyClaim<T> = { state: 'new'; key: string } | { state: 'done'; response: T } | { state: 'in_progress' };

/**
 * Reserva la clave (cuenta + acción + token del formulario). Si ya existía, devuelve la respuesta
 * guardada o «en curso». Si la base de datos falla, usa la memoria del proceso.
 */
export async function claimIdempotency<T>(accountId: string, action: string, token: string): Promise<IdempotencyClaim<T>> {
  const key = sha256(`${accountId}:${action}:${token}`);
  try {
    const inserted = await db().insert(idempotencyKeys).values({ key, accountId, action, response: null }).onConflictDoNothing().returning({ key: idempotencyKeys.key });
    if (inserted.length > 0) return { state: 'new', key };
    const [row] = await db().select({ response: idempotencyKeys.response }).from(idempotencyKeys).where(eq(idempotencyKeys.key, key)).limit(1);
    return row?.response === null || row?.response === undefined ? { state: 'in_progress' } : { state: 'done', response: row.response as T };
  } catch {
    const mem = memoryIdem();
    if (!mem.has(key)) {
      mem.set(key, null);
      return { state: 'new', key };
    }
    const response = mem.get(key);
    return response === null ? { state: 'in_progress' } : { state: 'done', response: response as T };
  }
}

export async function completeIdempotency(key: string, response: unknown): Promise<void> {
  if (memoryIdem().has(key)) {
    memoryIdem().set(key, response);
    return;
  }
  try {
    await db().update(idempotencyKeys).set({ response: response as object }).where(eq(idempotencyKeys.key, key));
  } catch {
    memoryIdem().set(key, response);
  }
}

/** Si la acción falla, se libera la clave para que el cliente pueda reintentar. */
export async function releaseIdempotency(key: string): Promise<void> {
  if (memoryIdem().delete(key)) return;
  try {
    await db().delete(idempotencyKeys).where(eq(idempotencyKeys.key, key));
  } catch {
    memoryIdem().delete(key);
  }
}
