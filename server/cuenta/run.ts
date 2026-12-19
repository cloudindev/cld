import 'server-only';
import { audit } from '../audit';
import { isRecentlyAuthenticated, ReauthRequiredError } from '../auth/reauth';
import { NotOwnedError } from '../guards/ownership-core';
import { log } from '../log';
import type { PanelContext } from '../panel/context';
import { billing, payments } from '../providers';
import { isProviderError } from '../providers/errors';
import { enforceRateLimit } from '../security/limits';
import { RateLimitedError, type RateLimitName } from '../security/rate-limit';
import { env, isMocked } from '../env';
import type { BankTransferDetails, CardMode } from './invoices';
import { CuentaError, type ClientScope, type CuentaDeps } from './services';
import type { ActionState } from './state';
import { createViesChecker, mockViesChecker, type ViesChecker } from './vies';

/**
 * Pegamento de las Server Actions del área «cuenta» con la seguridad común (docs/panel/areas.md, regla 4):
 *   1. acción sensible → confirmación reciente (si no, `reauth` y el formulario lleva a /panel/confirmar/);
 *   2. límite de uso por cuenta;
 *   3. la operación;
 *   4. auditoría con antes y después (sin secretos: `redactSecrets`), también de los fallos;
 *   5. errores → estado para el formulario. Solo se enseña el `customerMessage`; el interruptor apagado o
 *      un permiso de WHMCS que falta se muestran como «todavía no disponible» (`disabled`).
 */

/** Tipos cuyo intento ajeno ya audita el guarda común antes de llegar aquí. */
const GUARD_AUDITED = new Set(['invoice', 'paymethod', 'contact', 'service', 'domain', 'ticket', 'order']);

export function cuentaDeps(): CuentaDeps {
  return { billing: billing(), payments: payments() };
}

export function scopeOf(ctx: PanelContext, name?: string): ClientScope {
  return { clientId: ctx.clientId, email: ctx.email, name: name ?? ctx.displayName ?? undefined };
}

export interface RunOptions {
  /** `cuenta.datos.actualizar`, `factura.pago.tarjeta`… */
  action: string;
  targetType: string;
  targetId?: string | number | null;
  sensitive?: boolean;
  limit?: RateLimitName;
}

export interface RunResult<T> {
  message: string;
  data?: T;
  before?: unknown;
  after?: unknown;
  targetId?: string | number | null;
}

export async function runAction<T = undefined>(
  ctx: PanelContext, opts: RunOptions, fn: () => Promise<RunResult<T>>): Promise<ActionState<T>> {
  const base = { accountId: ctx.accountId, whmcsClientId: ctx.clientId, action: opts.action, targetType: opts.targetType, targetId: opts.targetId ?? null };
  if (opts.sensitive && !isRecentlyAuthenticated(ctx)) {
    return { status: 'reauth', message: 'Por seguridad, confirma que eres tú antes de seguir.' };
  }
  try {
    await enforceRateLimit(opts.limit ?? 'write', ctx.accountId);
  } catch (error) {
    if (error instanceof RateLimitedError) {
      await audit({ ...base, result: 'denied', detail: 'rate_limited' });
      return { status: 'error', message: error.customerMessage };
    }
    throw error;
  }
  try {
    const r = await fn();
    await audit({ ...base, targetId: r.targetId ?? base.targetId, result: 'success', before: r.before, after: r.after });
    return r.data === undefined ? { status: 'ok', message: r.message } : { status: 'ok', message: r.message, data: r.data };
  } catch (error) {
    if (error instanceof NotOwnedError) {
      // Los guardas comunes (server/guards/ownership.ts) ya auditan su intento; aquí solo los de esta área.
      if (!GUARD_AUDITED.has(error.targetType)) await audit({ ...base, action: 'security.ownership_denied', targetType: error.targetType, targetId: error.targetId, result: 'denied', detail: opts.action });
      return { status: 'error', message: 'No encontramos ese elemento en tu cuenta.' };
    }
    if (error instanceof ReauthRequiredError) return { status: 'reauth', message: 'Por seguridad, confirma que eres tú antes de seguir.' };
    if (error instanceof CuentaError) {
      await audit({ ...base, result: 'failure', detail: 'negocio' });
      return { status: 'error', message: error.customerMessage };
    }
    if (isProviderError(error)) {
      const disabled = error.kind === 'writes_disabled' || error.kind === 'not_configured' || error.kind === 'permission_denied';
      await audit({ ...base, result: disabled ? 'skipped' : 'failure', detail: error.detail });
      if (!disabled) log.warn('cuenta.action_failed', { action: opts.action, detail: error.detail });
      return disabled ? { status: 'disabled', message: error.customerMessage } : { status: 'error', message: error.customerMessage };
    }
    await audit({ ...base, result: 'failure', detail: error instanceof Error ? error.name : 'error' });
    log.error('cuenta.action_crashed', { action: opts.action, error: error instanceof Error ? error.name : 'error' });
    return { status: 'error', message: 'Ha ocurrido un error inesperado. Inténtalo de nuevo o abre un ticket.' };
  }
}

/** ¿Cómo se paga con tarjeta nueva? Stripe real (con claves), simulado, o nada. */
export function cardMode(): CardMode {
  const p = payments();
  if (p.name === 'mock') return 'mock';
  return p.configured && !!env().NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY ? 'stripe' : 'off';
}

export function stripePublishableKey(): string | null {
  return env().NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY ?? null;
}

/**
 * Datos de la cuenta de Cloudin para pagar por transferencia. WHMCS los guarda en la configuración de su
 * pasarela `banktransfer`, que la API no devuelve: se configuran en el entorno (CLOUDIN_BANK_TRANSFER_*).
 * En el modo demo son ficticios. Sin configurar → null (la pantalla remite al PDF o a un ticket).
 */
export function bankTransferDetails(): BankTransferDetails | null {
  const iban = process.env.CLOUDIN_BANK_TRANSFER_IBAN?.trim();
  const holder = process.env.CLOUDIN_BANK_TRANSFER_HOLDER?.trim();
  if (iban && holder) {
    return { iban, holder, bank: process.env.CLOUDIN_BANK_TRANSFER_BANK?.trim() || null, bic: process.env.CLOUDIN_BANK_TRANSFER_BIC?.trim() || null, demo: false };
  }
  if (billing().source === 'mock') return { iban: 'ES00 0000 0000 0000 0000 0000', holder: 'Cloudin (cuenta ficticia de la demo)', bank: 'Banco Demo', bic: 'DEMOESXXXXX', demo: true };
  return null;
}

/** VIES real, o el simulado si WHMCS va simulado (la demo y las pruebas no salen a Internet). */
export function viesChecker(): ViesChecker {
  return isMocked('whmcs') ? mockViesChecker : createViesChecker();
}
