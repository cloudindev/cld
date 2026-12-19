'use server';
import { audit } from '../audit';
import { NotOwnedError } from '../guards/ownership-core';
import { requireOwnedService } from '../guards/ownership';
import { requireActionContext, UnauthenticatedError, type PanelContext } from '../panel/context';
import { classifiedServices } from '../panel/services';
import { billing, infra } from '../providers';
import { enforceRateLimit } from '../security/limits';
import { cancelServiceOp, infraOp, orderUpgradeOp, quoteUpgradeOp, type OpResult, type OpsDeps, type QuoteOk, type OrderOk, type CancelOk, type InfraOk } from './operations';
import { belongsTo, type ServiceRoute } from './sections';
import { claimIdempotency, completeIdempotency, pendingCancellation, releaseIdempotency, rememberMockCancellation } from './stores';

/**
 * Server Actions del área «baremetal». Cada una: contexto de la sesión (nunca un clientId del formulario)
 * → lógica de `operations.ts` (zod, guarda, reglas, re-autenticación, límites, idempotencia, proveedor y
 * auditoría). Las Server Actions ya comprueban que el Origin coincide con el Host (CSRF).
 * No se usa `revalidatePath` ni `router.refresh()`: con el panel transmitido por partes la respuesta de la
 * acción no terminaba o el refresco se cancelaba. Las acciones de infraestructura devuelven el estado nuevo
 * de la máquina (`InfraOk.live`) y el formulario lo pinta; el resto enseña su propio resultado.
 */

export type ActionState<T extends object> = OpResult<T> | { ok: null };

function depsFor(ctx: PanelContext): OpsDeps {
  return {
    billing: billing(),
    infra: infra(),
    ownedService: async (rawId: unknown, route: ServiceRoute) => {
      const owned = await requireOwnedService(ctx, rawId);
      const service = (await classifiedServices(ctx.clientId)).find(s => s.serviceId === owned.serviceId && s.clientId === ctx.clientId);
      // Es suyo pero de otra sección: se trata como inexistente en esta (no es un intento de acceso ajeno).
      if (!service || !belongsTo(route, service.classification)) throw new NotOwnedError('service', owned.serviceId);
      return service;
    },
    audit,
    rateLimit: enforceRateLimit,
    idempotency: { claim: claimIdempotency, complete: completeIdempotency, release: releaseIdempotency },
    cancellations: { pending: pendingCancellation, rememberMock: rememberMockCancellation },
    now: () => new Date(),
  };
}

function fields(form: FormData, names: string[]): Record<string, string | undefined> {
  const out: Record<string, string | undefined> = {};
  for (const n of names) {
    const v = form.get(n);
    out[n] = typeof v === 'string' ? v : undefined;
  }
  return out;
}

async function run<T extends object>(fn: (ctx: PanelContext) => Promise<OpResult<T>>): Promise<OpResult<T>> {
  let ctx: PanelContext;
  try {
    ctx = await requireActionContext();
  } catch (error) {
    if (error instanceof UnauthenticatedError) return { ok: false, code: 'not_found', message: 'Tu sesión ha caducado. Vuelve a iniciar sesión.' };
    throw error;
  }
  return fn(ctx);
}

export async function quoteUpgradeAction(_prev: ActionState<QuoteOk>, form: FormData): Promise<ActionState<QuoteOk>> {
  return run(ctx => quoteUpgradeOp(ctx, depsFor(ctx), fields(form, ['serviceId', 'route', 'pid'])));
}

export async function orderUpgradeAction(_prev: ActionState<OrderOk>, form: FormData): Promise<ActionState<OrderOk>> {
  return run(ctx => orderUpgradeOp(ctx, depsFor(ctx), fields(form, ['serviceId', 'route', 'pid', 'gateway', 'confirm', 'token'])));
}

export async function cancelServiceAction(_prev: ActionState<CancelOk>, form: FormData): Promise<ActionState<CancelOk>> {
  return run(ctx => cancelServiceOp(ctx, depsFor(ctx), fields(form, ['serviceId', 'route', 'type', 'reason', 'confirm', 'token'])));
}

export async function infraAction(_prev: ActionState<InfraOk>, form: FormData): Promise<ActionState<InfraOk>> {
  const raw = fields(form, ['serviceId', 'route', 'op', 'imageId', 'snapshotId', 'name', 'confirm', 'token']);
  // Los campos vacíos del formulario no son valores.
  for (const k of Object.keys(raw)) if (raw[k] === '') raw[k] = undefined;
  return run(ctx => infraOp(ctx, depsFor(ctx), raw));
}
