import { beforeEach, describe, expect, it } from 'vitest';
import type { AuditEntry } from '../audit';
import { NotOwnedError, parseId, pickOwned } from '../guards/ownership-core';
import { classifyProduct } from '../panel/classify';
import type { ClassifiedService } from '../panel/services';
import { MockBilling } from '../providers/billing/mock';
import { MockInfra } from '../providers/infra/mock';
import type { IdempotencyClaim } from './stores';
import { cancelServiceOp, infraOp, orderUpgradeOp, quoteUpgradeOp, type OpsContext, type OpsDeps } from './operations';
import type { PendingCancellation } from './rules';
import { belongsTo, type ServiceRoute } from './sections';

const NOW = new Date('2026-12-19T10:00:00Z');
const TOKEN = 'tok_0123456789abcdef';

interface Harness {
  deps: OpsDeps;
  billing: MockBilling;
  infra: MockInfra;
  audits: AuditEntry[];
  calls: string[];
}

/** Dependencias de prueba: el guarda usa las mismas reglas puras que el real (parseId + pickOwned). */
function harness(ctx: OpsContext, opts: { billingWrites?: boolean; infraWrites?: boolean } = {}): Harness {
  const billing = new MockBilling({ writeEnabled: opts.billingWrites ?? true, now: () => NOW });
  const infra = new MockInfra({ writeEnabled: opts.infraWrites ?? true, now: () => NOW });
  const audits: AuditEntry[] = [];
  const calls: string[] = [];
  const idem = new Map<string, unknown>();
  const cancels = new Map<string, PendingCancellation>();
  const spy = <T extends object>(name: string, target: T): T =>
    new Proxy(target, {
      get(t, prop, receiver) {
        const value = Reflect.get(t, prop, receiver);
        if (typeof value !== 'function') return value;
        return (...args: unknown[]) => {
          calls.push(`${name}.${String(prop)}`);
          return (value as (...a: unknown[]) => unknown).apply(t, args);
        };
      },
    });
  const deps: OpsDeps = {
    billing: spy('billing', billing),
    infra: spy('infra', infra),
    ownedService: async (rawId: unknown, route: ServiceRoute): Promise<ClassifiedService> => {
      const id = parseId(rawId);
      // Defensa en profundidad: aunque la lista trajera servicios de otro cliente, pickOwned exige el clientId.
      const list = [...(await billing.listServices(ctx.clientId)), ...(await billing.listServices(9002))];
      const s = id === null ? null : pickOwned(list, id, ctx.clientId, x => x.serviceId, x => x.clientId);
      if (!s) throw new NotOwnedError('service', rawId);
      const p = (await billing.listProducts()).find(x => x.pid === s.pid);
      const classification = classifyProduct({ productName: s.productName, groupName: s.groupName, type: p?.type, module: p?.module, hasServer: s.serverId !== null });
      if (!belongsTo(route, classification)) throw new NotOwnedError('service', s.serviceId);
      return { ...s, classification };
    },
    audit: async e => {
      audits.push(e);
    },
    rateLimit: async () => undefined,
    idempotency: {
      claim: async <T,>(accountId: string, action: string, token: string): Promise<IdempotencyClaim<T>> => {
        const key = `${accountId}:${action}:${token}`;
        if (!idem.has(key)) {
          idem.set(key, null);
          return { state: 'new', key };
        }
        const r = idem.get(key);
        return r === null ? { state: 'in_progress' } : { state: 'done', response: r as T };
      },
      complete: async (key, response) => void idem.set(key, response),
      release: async key => void idem.delete(key),
    },
    cancellations: {
      pending: async (_source, clientId, serviceId) => cancels.get(`${clientId}:${serviceId}`) ?? null,
      rememberMock: (clientId, serviceId, value) => void cancels.set(`${clientId}:${serviceId}`, value),
    },
    now: () => NOW,
  };
  return { deps, billing, infra, audits, calls };
}

const fresh: OpsContext = { accountId: 'acc-9001', clientId: 9001, reauthAt: new Date(NOW.getTime() - 60_000), source: 'mock' };
const stale: OpsContext = { ...fresh, reauthAt: null };

describe('otro cliente no puede tocar lo que no es suyo', () => {
  let h: Harness;
  beforeEach(() => {
    h = harness(fresh);
  });

  it('cancelar, cambiar de plan o gestionar el servicio 6101 (de 9002) → not_found sin llamar a nada', async () => {
    const results = await Promise.all([
      cancelServiceOp(fresh, h.deps, { serviceId: '6101', route: 'otros', type: 'Immediate', reason: 'no es mío', confirm: 'on', token: TOKEN }),
      quoteUpgradeOp(fresh, h.deps, { serviceId: '6101', route: 'vps', pid: '14' }),
      orderUpgradeOp(fresh, h.deps, { serviceId: '6101', route: 'vps', pid: '14', gateway: 'stripe', confirm: 'on', token: TOKEN }),
      infraOp(fresh, h.deps, { serviceId: '6101', route: 'vps', op: 'reboot', confirm: 'on', token: TOKEN }),
    ]);
    for (const r of results) expect(r).toMatchObject({ ok: false, code: 'not_found' });
    expect(h.calls.filter(c => !c.endsWith('.listServices') && !c.endsWith('.listProducts'))).toEqual([]);
    expect(h.audits).toEqual([]);
  });

  it('el cliente 9002 tampoco puede con las máquinas de 9001', async () => {
    const other: OpsContext = { accountId: 'acc-9002', clientId: 9002, reauthAt: NOW, source: 'mock' };
    const h2 = harness(other);
    const r = await infraOp(other, h2.deps, { serviceId: '5202', route: 'vps', op: 'stop', confirm: 'on', token: TOKEN });
    expect(r).toMatchObject({ ok: false, code: 'not_found' });
    expect(h2.calls.some(c => c.startsWith('infra.'))).toBe(false);
    expect((await h2.infra.getServer({ serviceId: 5202, kind: 'vps', hostname: null, ip: null }))?.powerState).toBe('running');
  });

  it('ids raros o de otra sección → not_found', async () => {
    for (const serviceId of ['abc', '-1', '5202; DROP', '']) {
      expect(await infraOp(fresh, h.deps, { serviceId, route: 'vps', op: 'start', token: TOKEN })).toMatchObject({ ok: false, code: 'not_found' });
    }
    // 5203 es un dedicado: no se gestiona por la ruta de VPS.
    expect(await infraOp(fresh, h.deps, { serviceId: '5203', route: 'vps', op: 'reboot', confirm: 'on', token: TOKEN })).toMatchObject({ ok: false, code: 'not_found' });
  });
});

describe('cancelación', () => {
  it('pide confirmar la identidad', async () => {
    const h = harness(stale);
    const r = await cancelServiceOp(stale, h.deps, { serviceId: '5301', route: 'otros', type: 'End of Billing Period', reason: 'Ya no lo necesito', confirm: 'on', token: TOKEN });
    expect(r).toMatchObject({ ok: false, code: 'needs_reauth' });
    expect(h.calls).not.toContain('billing.requestCancellation');
  });

  it('valida motivo y casilla', async () => {
    const h = harness(fresh);
    expect(await cancelServiceOp(fresh, h.deps, { serviceId: '5301', route: 'otros', type: 'Immediate', reason: 'no', confirm: 'on', token: TOKEN })).toMatchObject({ ok: false, code: 'invalid' });
    expect(await cancelServiceOp(fresh, h.deps, { serviceId: '5301', route: 'otros', type: 'Immediate', reason: 'Ya no lo necesito', token: TOKEN })).toMatchObject({ ok: false, code: 'invalid' });
  });

  it('envía la solicitud, la audita, no la repite con el mismo envío y no deja pedir otra', async () => {
    const h = harness(fresh);
    const input = { serviceId: '5301', route: 'otros', type: 'End of Billing Period', reason: 'Ya no lo necesito', confirm: 'on', token: TOKEN };
    expect(await cancelServiceOp(fresh, h.deps, input)).toEqual({ ok: true, type: 'End of Billing Period' });
    expect(h.calls.filter(c => c === 'billing.requestCancellation')).toHaveLength(1);
    expect(h.audits).toEqual([expect.objectContaining({ action: 'baremetal.service.cancel', targetId: 5301, result: 'success', whmcsClientId: 9001 })]);
    // Mismo token (doble clic): ya hay una solicitud → no se envía otra.
    const again = await cancelServiceOp(fresh, h.deps, input);
    expect(again).toMatchObject({ ok: false, code: 'not_allowed' });
    expect(h.calls.filter(c => c === 'billing.requestCancellation')).toHaveLength(1);
  });

  it('con las escrituras de WHMCS apagadas: «todavía no disponible» y auditoría «skipped»', async () => {
    const h = harness(fresh, { billingWrites: false });
    const r = await cancelServiceOp(fresh, h.deps, { serviceId: '5202', route: 'vps', type: 'Immediate', reason: 'Me cambio de proveedor', confirm: 'on', token: TOKEN });
    expect(r).toMatchObject({ ok: false, code: 'writes_disabled' });
    expect(h.audits).toEqual([expect.objectContaining({ result: 'skipped' })]);
  });
});

describe('cambio de plan', () => {
  it('calcula con WHMCS (calconly) solo planes permitidos', async () => {
    const h = harness(fresh);
    expect(await quoteUpgradeOp(fresh, h.deps, { serviceId: '5202', route: 'vps', pid: '3' })).toMatchObject({ ok: false, code: 'invalid' });
    const q = await quoteUpgradeOp(fresh, h.deps, { serviceId: '5202', route: 'vps', pid: '14' });
    expect(q).toMatchObject({ ok: true, quote: { pid: 14, planName: 'CVPS 1', newRecurringCents: 2900 } });
    expect(h.calls).toContain('billing.quoteUpgrade');
  });

  it('crea el pedido una sola vez aunque se envíe dos veces', async () => {
    const h = harness(fresh);
    const input = { serviceId: '5202', route: 'vps', pid: '14', gateway: 'banktransfer', confirm: 'on', token: TOKEN };
    const first = await orderUpgradeOp(fresh, h.deps, input);
    expect(first).toMatchObject({ ok: true });
    const second = await orderUpgradeOp(fresh, h.deps, input);
    expect(second).toEqual(first);
    expect(h.calls.filter(c => c === 'billing.upgradeService')).toHaveLength(1);
    expect(h.audits).toEqual([expect.objectContaining({ action: 'baremetal.service.upgrade', result: 'success', after: expect.objectContaining({ pid: 14, gateway: 'banktransfer' }) })]);
  });

  it('sin confirmar o con una pasarela inventada no hace nada', async () => {
    const h = harness(fresh);
    expect(await orderUpgradeOp(fresh, h.deps, { serviceId: '5202', route: 'vps', pid: '14', gateway: 'stripe', token: TOKEN })).toMatchObject({ code: 'invalid' });
    expect(await orderUpgradeOp(fresh, h.deps, { serviceId: '5202', route: 'vps', pid: '14', gateway: 'bitcoin', confirm: 'on', token: TOKEN })).toMatchObject({ code: 'invalid' });
    expect(h.calls).not.toContain('billing.upgradeService');
  });
});

describe('infraestructura', () => {
  it('reiniciar pide la casilla; apagar pide además la identidad', async () => {
    const h = harness(stale);
    expect(await infraOp(stale, h.deps, { serviceId: '5202', route: 'vps', op: 'reboot', token: TOKEN })).toMatchObject({ code: 'invalid' });
    expect(await infraOp(stale, h.deps, { serviceId: '5202', route: 'vps', op: 'reboot', confirm: 'on', token: TOKEN })).toMatchObject({ ok: true, op: 'reboot' });
    expect(await infraOp(stale, h.deps, { serviceId: '5202', route: 'vps', op: 'stop', confirm: 'on', token: 'tok_stop_0123456789' })).toMatchObject({ code: 'needs_reauth' });
    expect((await h.infra.getServer({ serviceId: 5202, kind: 'vps', hostname: null, ip: null }))?.powerState).toBe('running');
  });

  it('apaga, audita antes y después, y luego deja encender', async () => {
    const h = harness(fresh);
    expect(await infraOp(fresh, h.deps, { serviceId: '5202', route: 'vps', op: 'stop', confirm: 'on', token: TOKEN })).toMatchObject({ ok: true });
    expect(h.audits[0]).toMatchObject({ action: 'baremetal.power.stop', result: 'success', before: { powerState: 'running' } });
    expect(await infraOp(fresh, h.deps, { serviceId: '5202', route: 'vps', op: 'stop', confirm: 'on', token: 'tok_second_0123456789' })).toMatchObject({ code: 'not_allowed' });
    expect(await infraOp(fresh, h.deps, { serviceId: '5202', route: 'vps', op: 'start', token: 'tok_third_0123456789' })).toMatchObject({ ok: true });
  });

  it('el enlace de la consola no queda en la auditoría', async () => {
    const h = harness(fresh);
    const r = await infraOp(fresh, h.deps, { serviceId: '5202', route: 'vps', op: 'console', token: TOKEN });
    expect(r).toMatchObject({ ok: true, console: { url: expect.stringMatching(/^https:\/\//) } });
    expect(JSON.stringify(h.audits)).not.toContain('https://');
  });

  it('snapshots e imágenes: solo los de esa máquina', async () => {
    const h = harness(fresh);
    expect(await infraOp(fresh, h.deps, { serviceId: '5202', route: 'vps', op: 'snapshot.delete', snapshotId: 'snap-otro-1', confirm: 'on', token: TOKEN })).toMatchObject({ code: 'not_found' });
    expect(await infraOp(fresh, h.deps, { serviceId: '5202', route: 'vps', op: 'reinstall', imageId: 'windows-2022', confirm: 'on', token: TOKEN })).toMatchObject({ code: 'invalid' });
    expect(await infraOp(fresh, h.deps, { serviceId: '5202', route: 'vps', op: 'snapshot.create', name: 'Antes de <script>', token: TOKEN })).toMatchObject({ code: 'invalid' });
    expect(await infraOp(fresh, h.deps, { serviceId: '5202', route: 'vps', op: 'snapshot.create', name: 'Antes de migrar', token: TOKEN })).toMatchObject({ ok: true });
    // Máximo 2: ya hay 2.
    expect(await infraOp(fresh, h.deps, { serviceId: '5202', route: 'vps', op: 'snapshot.create', name: 'Otro', token: 'tok_more_0123456789' })).toMatchObject({ code: 'not_allowed' });
    expect(await infraOp(fresh, h.deps, { serviceId: '5202', route: 'vps', op: 'snapshot.delete', snapshotId: 'snap-5202-1', confirm: 'on', token: TOKEN })).toMatchObject({ ok: true });
  });

  it('servidor sin proveedor (CVPS con Plesk) o suspendido → not_allowed', async () => {
    const h = harness(fresh);
    expect(await infraOp(fresh, h.deps, { serviceId: '5201', route: 'vps', op: 'reboot', confirm: 'on', token: TOKEN })).toMatchObject({ code: 'not_allowed' });
    expect(await infraOp(fresh, h.deps, { serviceId: '5203', route: 'dedicados', op: 'reboot', confirm: 'on', token: TOKEN })).toMatchObject({ code: 'not_allowed' });
  });

  it('con las escrituras apagadas: writes_disabled y auditoría «skipped»', async () => {
    const h = harness(fresh, { infraWrites: false });
    expect(await infraOp(fresh, h.deps, { serviceId: '5202', route: 'vps', op: 'reboot', confirm: 'on', token: TOKEN })).toMatchObject({ code: 'writes_disabled' });
    expect(h.audits).toEqual([expect.objectContaining({ result: 'skipped' })]);
  });
});
