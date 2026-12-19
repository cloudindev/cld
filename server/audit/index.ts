import 'server-only';
import { auditLog, db } from '../db';
import { log } from '../log';
import { requestMeta } from '../security/request';
import { redactSecrets } from './redact';

/**
 * Registro de auditoría (tabla `audit_log`): quién, qué, sobre qué, antes/después, IP y resultado.
 * Obligatorio en acciones sensibles (doc §3.3) y en todo acceso denegado por propiedad. Nunca lanza:
 * si la base de datos falla se deja constancia en el log (sin datos personales) y la acción sigue su curso.
 */

export type AuditResult = 'success' | 'failure' | 'denied' | 'skipped';

export interface AuditEntry {
  accountId?: string | null;
  whmcsClientId?: number | null;
  /** `dominio.ns.cambiar`, `auth.login`, `hosting.buzon.borrar`… (formato `area.objeto.verbo`). */
  action: string;
  targetType?: 'service' | 'domain' | 'ticket' | 'invoice' | 'contact' | 'paymethod' | 'account' | 'order' | 'mailbox' | 'database' | 'dns' | string;
  targetId?: string | number | null;
  result: AuditResult;
  before?: unknown;
  after?: unknown;
  /** Motivo técnico corto (sin datos personales). */
  detail?: string;
}

export async function audit(entry: AuditEntry): Promise<void> {
  try {
    const meta = await requestMeta().catch(() => ({ ip: null, userAgent: null }));
    await db()
      .insert(auditLog)
      .values({
        accountId: entry.accountId ?? null,
        whmcsClientId: entry.whmcsClientId ?? null,
        action: entry.action,
        targetType: entry.targetType ?? null,
        targetId: entry.targetId === undefined || entry.targetId === null ? null : String(entry.targetId),
        result: entry.result,
        before: entry.before === undefined ? null : redactSecrets(entry.before),
        after: entry.after === undefined ? null : redactSecrets(entry.after),
        detail: entry.detail?.slice(0, 300) ?? null,
        ip: meta.ip,
        userAgent: meta.userAgent,
      });
  } catch (error) {
    log.error('audit.write_failed', { action: entry.action, result: entry.result, error: error instanceof Error ? error.name : 'error' });
  }
}

export { redactSecrets };
