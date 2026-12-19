import { z } from 'zod';
import type { AuditEntry } from '../audit';
import { isRecentlyAuthenticated } from '../auth/reauth-core';
import { NotOwnedError } from '../guards/ownership-core';
import type { ClassifiedService } from '../panel/services';
import type { Billing, BillingCycle } from '../providers/billing/types';
import { isProviderError, ProviderError } from '../providers/errors';
import type { InfraProvider, InfraRef, InfraServer, Snapshot } from '../providers/infra/types';
import { RateLimitedError, type RateLimitName } from '../security/rate-limit';
import { cancellationEligibility, INFRA_OPS, infraOpAllowed, type InfraOp, type PendingCancellation } from './rules';
import { ROUTES, type ServiceRoute } from './sections';
import { defaultGateway, upgradeCandidates, UPGRADE_GATEWAYS, upgradeEligibility, type UpgradeCandidate } from './upgrade';
import type { IdempotencyClaim } from './stores';

/**
 * Lógica de las acciones del área «baremetal» (cambio de plan, cancelación y operaciones de
 * infraestructura), separada de las Server Actions para probarla con dependencias simuladas.
 *
 * Orden en TODAS (docs/panel/areas.md, regla 1 y 4):
 *   1. zod sobre la entrada (el id del servicio llega sin validar y lo valida el guarda);
 *   2. guarda de propiedad (`deps.ownedService`) → si no es del cliente, `not_found` y NO se llama a nada;
 *   3. reglas del negocio (estado, plan permitido, capacidades…);
 *   4. confirmación de identidad si la acción es sensible, y casilla de confirmación;
 *   5. límite de uso e idempotencia;
 *   6. proveedor, con los datos del guarda (nunca con los del formulario);
 *   7. auditoría con antes y después.
 */

export interface OpsContext {
  accountId: string;
  clientId: number;
  reauthAt: Date | null;
  source: 'whmcs' | 'mock';
}

export interface OpsDeps {
  billing: Pick<Billing, 'listProducts' | 'quoteUpgrade' | 'upgradeService' | 'requestCancellation'>;
  infra: InfraProvider;
  /** Guarda: servicio del cliente de la sesión y de esa sección; si no, lanza `NotOwnedError`. */
  ownedService: (rawId: unknown, route: ServiceRoute) => Promise<ClassifiedService>;
  audit: (entry: AuditEntry) => Promise<void>;
  rateLimit: (name: RateLimitName, key: string) => Promise<void>;
  idempotency: {
    claim: <T>(accountId: string, action: string, token: string) => Promise<IdempotencyClaim<T>>;
    complete: (key: string, response: unknown) => Promise<void>;
    release: (key: string) => Promise<void>;
  };
  cancellations: {
    pending: (source: OpsContext['source'], clientId: number, serviceId: number) => Promise<PendingCancellation | null>;
    rememberMock: (clientId: number, serviceId: number, value: PendingCancellation) => void;
  };
  now: () => Date;
}

export type OpErrorCode = 'invalid' | 'not_found' | 'not_allowed' | 'needs_reauth' | 'rate_limited' | 'duplicate' | 'writes_disabled' | 'unavailable' | 'provider';

export type OpFailure = { ok: false; code: OpErrorCode; message: string };
export type OpResult<T extends object = object> = ({ ok: true } & T) | OpFailure;

const fail = (code: OpErrorCode, message: string): OpFailure => ({ ok: false, code, message });

// ─── entradas ───────────────────────────────────────────────────────────────

const routeSchema = z.enum(['vps', 'dedicados', 'licencias', 'ip', 'otros']);
const tokenSchema = z.string().regex(/^[A-Za-z0-9_-]{16,64}$/, 'El formulario ha caducado. Recarga la página.');
const confirmSchema = z.literal('on', { errorMap: () => ({ message: 'Marca la casilla para confirmar.' }) });

export const quoteSchema = z.object({
  serviceId: z.unknown(),
  route: routeSchema,
  pid: z.coerce.number({ invalid_type_error: 'Elige un plan.' }).int().positive('Elige un plan.'),
});

export const orderSchema = quoteSchema.extend({
  gateway: z.enum(UPGRADE_GATEWAYS, { errorMap: () => ({ message: 'Elige la forma de pago.' }) }),
  confirm: confirmSchema,
  token: tokenSchema,
});

export const cancelSchema = z.object({
  serviceId: z.unknown(),
  route: routeSchema,
  type: z.enum(['End of Billing Period', 'Immediate'], { errorMap: () => ({ message: 'Elige cuándo cancelar.' }) }),
  reason: z.string().trim().min(5, 'Cuéntanos brevemente el motivo (mínimo 5 caracteres).').max(1000, 'El motivo es demasiado largo (máximo 1000 caracteres).'),
  confirm: confirmSchema,
  token: tokenSchema,
});

export const infraSchema = z.object({
  serviceId: z.unknown(),
  route: z.enum(['vps', 'dedicados']),
  op: z.enum(['start', 'stop', 'reboot', 'console', 'reinstall', 'snapshot.create', 'snapshot.restore', 'snapshot.delete']),
  imageId: z.string().regex(/^[A-Za-z0-9._:-]{1,80}$/).optional(),
  snapshotId: z.string().regex(/^[A-Za-z0-9._:-]{1,80}$/).optional(),
  name: z.string().trim().min(1, 'Ponle un nombre al snapshot.').max(40, 'Máximo 40 caracteres.').regex(/^[\p{L}\p{N} ._()-]+$/u, 'Usa solo letras, números, espacios y . _ - ( )').optional(),
  confirm: z.literal('on').optional(),
  token: tokenSchema,
});

function firstIssue(error: z.ZodError): string {
  return error.issues[0]?.message ?? 'Revisa los datos.';
}

// ─── errores comunes ────────────────────────────────────────────────────────

function toFailure(error: unknown): OpFailure {
  if (error instanceof NotOwnedError) return fail('not_found', 'No encontramos ese servicio en tu cuenta.');
  if (error instanceof RateLimitedError) return fail('rate_limited', error.customerMessage);
  if (isProviderError(error)) {
    if (error.kind === 'writes_disabled') return fail('writes_disabled', error.customerMessage);
    if (error.kind === 'not_configured' || error.kind === 'permission_denied') return fail('unavailable', error.customerMessage);
    return fail('provider', error.customerMessage);
  }
  throw error;
}

function auditResultOf(error: unknown): 'skipped' | 'failure' {
  return isProviderError(error) && (error.kind === 'writes_disabled' || error.kind === 'not_configured' || error.kind === 'permission_denied') ? 'skipped' : 'failure';
}

function detailOf(error: unknown): string {
  return isProviderError(error) ? error.detail : error instanceof Error ? error.name : 'error';
}

// ─── cambio de plan ─────────────────────────────────────────────────────────

export interface QuoteOk {
  quote: { pid: number; planName: string; priceCents: number; newRecurringCents: number | null; daysUntilRenewal: number | null; currency: string };
}

type Resolved = { ok: true; candidate: UpgradeCandidate; cycle: BillingCycle } | { ok: false; failure: OpFailure };

async function resolveCandidate(deps: OpsDeps, service: ClassifiedService, pid: number): Promise<Resolved> {
  const eligibility = upgradeEligibility(service);
  if (!eligibility.ok) return { ok: false, failure: fail('not_allowed', eligibility.reason) };
  const catalog = await deps.billing.listProducts();
  const candidate = upgradeCandidates(service, catalog).find(c => c.pid === pid);
  if (!candidate) return { ok: false, failure: fail('invalid', 'Ese plan no está disponible para este servicio.') };
  return { ok: true, candidate, cycle: eligibility.cycle };
}

export async function quoteUpgradeOp(ctx: OpsContext, deps: OpsDeps, raw: unknown): Promise<OpResult<QuoteOk>> {
  const parsed = quoteSchema.safeParse(raw);
  if (!parsed.success) return fail('invalid', firstIssue(parsed.error));
  try {
    const service = await deps.ownedService(parsed.data.serviceId, parsed.data.route);
    const r = await resolveCandidate(deps, service, parsed.data.pid);
    if (!r.ok) return r.failure;
    await deps.rateLimit('write', ctx.accountId);
    const q = await deps.billing.quoteUpgrade({ serviceId: service.serviceId, type: 'product', newProductId: r.candidate.pid, newBillingCycle: r.cycle, paymentMethod: defaultGateway(service.paymentMethod) });
    return { ok: true, quote: { pid: r.candidate.pid, planName: r.candidate.name, priceCents: q.priceCents, newRecurringCents: q.newRecurringCents, daysUntilRenewal: q.daysUntilRenewal, currency: r.candidate.currency } };
  } catch (error) {
    return toFailure(error);
  }
}

export interface OrderOk {
  orderId: number;
  invoiceId: number | null;
}

export async function orderUpgradeOp(ctx: OpsContext, deps: OpsDeps, raw: unknown): Promise<OpResult<OrderOk>> {
  const parsed = orderSchema.safeParse(raw);
  if (!parsed.success) return fail('invalid', firstIssue(parsed.error));
  const input = parsed.data;
  let claimKey: string | null = null;
  let serviceId: number | null = null;
  try {
    const service = await deps.ownedService(input.serviceId, input.route);
    serviceId = service.serviceId;
    const r = await resolveCandidate(deps, service, input.pid);
    if (!r.ok) return r.failure;
    await deps.rateLimit('sensitive', ctx.accountId);
    const claim = await deps.idempotency.claim<OrderOk>(ctx.accountId, 'baremetal.upgrade', input.token);
    if (claim.state === 'done') return { ok: true, ...claim.response };
    if (claim.state === 'in_progress') return fail('duplicate', 'Ya estamos procesando este cambio de plan. Espera unos segundos y recarga la página.');
    claimKey = claim.key;
    const before = { pid: service.pid, product: service.productName, recurringCents: service.recurringCents, cycle: service.billingCycle };
    const result = await deps.billing.upgradeService({ serviceId: service.serviceId, type: 'product', newProductId: r.candidate.pid, newBillingCycle: r.cycle, paymentMethod: input.gateway });
    await deps.idempotency.complete(claimKey, result);
    await deps.audit({ accountId: ctx.accountId, whmcsClientId: ctx.clientId, action: 'baremetal.service.upgrade', targetType: 'service', targetId: service.serviceId, result: 'success', before, after: { pid: r.candidate.pid, product: r.candidate.name, gateway: input.gateway, orderId: result.orderId, invoiceId: result.invoiceId } });
    return { ok: true, orderId: result.orderId, invoiceId: result.invoiceId };
  } catch (error) {
    if (claimKey) await deps.idempotency.release(claimKey);
    if (serviceId !== null && !(error instanceof RateLimitedError)) {
      await deps.audit({ accountId: ctx.accountId, whmcsClientId: ctx.clientId, action: 'baremetal.service.upgrade', targetType: 'service', targetId: serviceId, result: auditResultOf(error), detail: detailOf(error) });
    }
    return toFailure(error);
  }
}

// ─── cancelación ────────────────────────────────────────────────────────────

export interface CancelOk {
  type: PendingCancellation['type'];
}

export async function cancelServiceOp(ctx: OpsContext, deps: OpsDeps, raw: unknown): Promise<OpResult<CancelOk>> {
  const parsed = cancelSchema.safeParse(raw);
  if (!parsed.success) return fail('invalid', firstIssue(parsed.error));
  const input = parsed.data;
  let claimKey: string | null = null;
  let serviceId: number | null = null;
  try {
    const service = await deps.ownedService(input.serviceId, input.route);
    serviceId = service.serviceId;
    const pending = await deps.cancellations.pending(ctx.source, ctx.clientId, service.serviceId);
    const eligibility = cancellationEligibility(service, pending);
    if (!eligibility.ok) return fail('not_allowed', eligibility.reason);
    if (!isRecentlyAuthenticated(ctx, deps.now().getTime())) return fail('needs_reauth', 'Por seguridad, confirma que eres tú antes de cancelar el servicio.');
    await deps.rateLimit('sensitive', ctx.accountId);
    const claim = await deps.idempotency.claim<CancelOk>(ctx.accountId, 'baremetal.cancel', input.token);
    if (claim.state === 'done') return { ok: true, ...claim.response };
    if (claim.state === 'in_progress') return fail('duplicate', 'Ya estamos registrando la cancelación. Espera unos segundos y recarga la página.');
    claimKey = claim.key;
    await deps.billing.requestCancellation(service.serviceId, { type: input.type, reason: input.reason });
    const response: CancelOk = { type: input.type };
    await deps.idempotency.complete(claimKey, response);
    // La auditoría es también el registro de «solicitud enviada» (server/baremetal/stores.ts).
    await deps.audit({ accountId: ctx.accountId, whmcsClientId: ctx.clientId, action: 'baremetal.service.cancel', targetType: 'service', targetId: service.serviceId, result: 'success', before: { status: service.status, nextDueDate: service.nextDueDate }, after: { type: input.type } });
    if (ctx.source === 'mock') deps.cancellations.rememberMock(ctx.clientId, service.serviceId, { requestedAt: deps.now().toISOString(), type: input.type });
    return { ok: true, ...response };
  } catch (error) {
    if (claimKey) await deps.idempotency.release(claimKey);
    if (serviceId !== null && !(error instanceof RateLimitedError)) {
      await deps.audit({ accountId: ctx.accountId, whmcsClientId: ctx.clientId, action: 'baremetal.service.cancel', targetType: 'service', targetId: serviceId, result: auditResultOf(error), detail: detailOf(error) });
    }
    return toFailure(error);
  }
}

// ─── infraestructura ────────────────────────────────────────────────────────

/** Estado de la máquina después de la operación (lo pinta el formulario sin recargar la página). */
export interface InfraLive {
  powerState: InfraServer['powerState'];
  os: string | null;
  snapshots: Snapshot[];
}

export interface InfraOk {
  op: InfraOp;
  message: string;
  console?: { url: string; expiresAt: string };
  live?: InfraLive;
}

const DONE_MESSAGE: Record<InfraOp, string> = {
  start: 'Encendiendo el servidor. Tardará uno o dos minutos en estar disponible.',
  stop: 'Apagando el servidor.',
  reboot: 'Reiniciando el servidor. Tardará uno o dos minutos en volver.',
  console: 'Consola lista. El enlace caduca en unos minutos y solo vale una vez.',
  reinstall: 'Reinstalación en marcha. Te enviaremos por email los datos de acceso cuando termine.',
  'snapshot.create': 'Snapshot creado.',
  'snapshot.restore': 'Restaurando el snapshot. El servidor se reiniciará.',
  'snapshot.delete': 'Snapshot borrado.',
};

export function infraRefOf(service: ClassifiedService, route: 'vps' | 'dedicados'): InfraRef {
  return { serviceId: service.serviceId, kind: ROUTES[route].infraKind ?? 'vps', hostname: service.domain, ip: service.dedicatedIp };
}

export async function infraOp(ctx: OpsContext, deps: OpsDeps, raw: unknown): Promise<OpResult<InfraOk>> {
  const parsed = infraSchema.safeParse(raw);
  if (!parsed.success) return fail('invalid', firstIssue(parsed.error));
  const input = parsed.data;
  const info = INFRA_OPS[input.op];
  let claimKey: string | null = null;
  let serviceId: number | null = null;
  try {
    const service = await deps.ownedService(input.serviceId, input.route);
    serviceId = service.serviceId;
    const ref = infraRefOf(service, input.route);
    const server = await deps.infra.getServer(ref);
    const snapshots = server?.capabilities.includes('snapshots') ? await deps.infra.listSnapshots(ref) : [];
    const allowed = infraOpAllowed(input.op, service.status, server, snapshots.length);
    if (!allowed.ok) return fail('not_allowed', allowed.reason);
    // Los recursos que se tocan tienen que ser de ESTA máquina (lista del proveedor, no del formulario).
    if ((input.op === 'snapshot.restore' || input.op === 'snapshot.delete') && !snapshots.some(s => s.snapshotId === input.snapshotId)) return fail('not_found', 'Ese snapshot no existe en este servidor.');
    if (input.op === 'reinstall') {
      const images = await deps.infra.listImages(ref);
      if (!images.some(i => i.imageId === input.imageId)) return fail('invalid', 'Elige un sistema operativo de la lista.');
    }
    if (input.op === 'snapshot.create' && !input.name) return fail('invalid', 'Ponle un nombre al snapshot.');
    if (info.confirm && input.confirm !== 'on') return fail('invalid', 'Marca la casilla para confirmar.');
    if (info.reauth && !isRecentlyAuthenticated(ctx, deps.now().getTime())) return fail('needs_reauth', 'Por seguridad, confirma que eres tú antes de continuar.');
    await deps.rateLimit(info.reauth ? 'sensitive' : 'write', ctx.accountId);
    const claim = await deps.idempotency.claim<InfraOk>(ctx.accountId, `baremetal.infra.${input.op}`, input.token);
    // La consola es un enlace de un solo uso: no se repite la respuesta guardada, se pide otra.
    if (claim.state === 'done' && input.op !== 'console') return { ok: true, ...claim.response };
    if (claim.state !== 'new') return fail('duplicate', 'Esta acción ya se ha enviado. Recarga la página para ver el estado.');
    claimKey = claim.key;
    const before = { powerState: server!.powerState, os: server!.os };
    let result: InfraOk;
    let after: Record<string, unknown>;
    switch (input.op) {
      case 'start':
      case 'stop':
      case 'reboot': {
        const task = await deps.infra.power(ref, input.op);
        result = { op: input.op, message: DONE_MESSAGE[input.op] };
        after = { taskId: task.taskId, status: task.status };
        break;
      }
      case 'console': {
        const session = await deps.infra.openConsole(ref);
        if (!/^https:\/\//.test(session.url)) throw new ProviderError('infra: consola sin https', { provider: 'infra', action: 'openConsole', kind: 'invalid_response' });
        result = { op: input.op, message: DONE_MESSAGE.console, console: { url: session.url, expiresAt: session.expiresAt } };
        // El enlace de la consola es una credencial: no se guarda ni en la auditoría ni en la idempotencia.
        after = { expiresAt: session.expiresAt };
        break;
      }
      case 'reinstall': {
        const task = await deps.infra.reinstall(ref, input.imageId!);
        result = { op: input.op, message: DONE_MESSAGE.reinstall };
        after = { imageId: input.imageId, taskId: task.taskId };
        break;
      }
      case 'snapshot.create': {
        const task = await deps.infra.createSnapshot(ref, input.name!);
        result = { op: input.op, message: DONE_MESSAGE['snapshot.create'] };
        after = { name: input.name, taskId: task.taskId };
        break;
      }
      case 'snapshot.restore': {
        const task = await deps.infra.restoreSnapshot(ref, input.snapshotId!);
        result = { op: input.op, message: DONE_MESSAGE['snapshot.restore'] };
        after = { snapshotId: input.snapshotId, taskId: task.taskId };
        break;
      }
      case 'snapshot.delete': {
        const task = await deps.infra.deleteSnapshot(ref, input.snapshotId!);
        result = { op: input.op, message: DONE_MESSAGE['snapshot.delete'] };
        after = { snapshotId: input.snapshotId, taskId: task.taskId };
        break;
      }
    }
    // Estado nuevo para la pantalla (si falla la lectura, la operación ya está hecha: se deja sin él).
    try {
      const now = await deps.infra.getServer(ref);
      if (now) result.live = { powerState: now.powerState, os: now.os, snapshots: now.capabilities.includes('snapshots') ? await deps.infra.listSnapshots(ref) : [] };
    } catch {
      // sin estado nuevo
    }
    await deps.idempotency.complete(claimKey, input.op === 'console' ? { op: 'console', message: DONE_MESSAGE.console } : result);
    await deps.audit({ accountId: ctx.accountId, whmcsClientId: ctx.clientId, action: info.auditAction, targetType: 'service', targetId: service.serviceId, result: 'success', before, after });
    return { ok: true, ...result };
  } catch (error) {
    if (claimKey) await deps.idempotency.release(claimKey);
    if (serviceId !== null && !(error instanceof RateLimitedError)) {
      await deps.audit({ accountId: ctx.accountId, whmcsClientId: ctx.clientId, action: info.auditAction, targetType: 'service', targetId: serviceId, result: auditResultOf(error), detail: detailOf(error) });
    }
    return toFailure(error);
  }
}
