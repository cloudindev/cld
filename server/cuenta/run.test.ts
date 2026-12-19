import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NotOwnedError } from '../guards/ownership-core';
import { writesDisabled, ProviderError } from '../providers/errors';
import type { PanelContext } from '../panel/context';

const audits: { action: string; result: string; targetType?: string }[] = [];
let limited = false;

vi.mock('../audit', () => ({ audit: async (e: { action: string; result: string; targetType?: string }) => void audits.push(e) }));
vi.mock('../security/limits', async () => {
  const { RateLimitedError } = await import('../security/rate-limit');
  return { enforceRateLimit: async () => { if (limited) throw new RateLimitedError(120); } };
});

const { runAction } = await import('./run');
const { CuentaError } = await import('./services');

const ctx = (reauthAt: Date | null): PanelContext => ({ accountId: 'a-1', sessionId: 's-1', clientId: 9001, whmcsUserId: 7001, email: 'demo@cloudin.test', displayName: null, source: 'mock', totpEnabled: false, reauthAt });

beforeEach(() => {
  audits.length = 0;
  limited = false;
});

describe('runAction (pegamento de seguridad del área)', () => {
  it('acción sensible sin confirmación reciente: pide confirmar y no ejecuta nada', async () => {
    const fn = vi.fn(async () => ({ message: 'hecho' }));
    const r = await runAction(ctx(new Date(Date.now() - 60 * 60_000)), { action: 'x', targetType: 'account', sensitive: true }, fn);
    expect(r.status).toBe('reauth');
    expect(fn).not.toHaveBeenCalled();
  });
  it('hecho: audita el éxito', async () => {
    const r = await runAction(ctx(new Date()), { action: 'cuenta.datos.actualizar', targetType: 'account', sensitive: true }, async () => ({ message: 'Guardado', before: { a: 1 }, after: { a: 2 } }));
    expect(r).toEqual({ status: 'ok', message: 'Guardado' });
    expect(audits).toEqual([expect.objectContaining({ action: 'cuenta.datos.actualizar', result: 'success' })]);
  });
  it('interruptor apagado o permiso que falta → «todavía no disponible», auditado como omitido', async () => {
    const r = await runAction(ctx(new Date()), { action: 'x', targetType: 'invoice' }, async () => {
      throw writesDisabled('whmcs', 'CapturePayment');
    });
    expect(r.status).toBe('disabled');
    expect(audits[0]?.result).toBe('skipped');
    const p = await runAction(ctx(new Date()), { action: 'x', targetType: 'invoice' }, async () => {
      throw new ProviderError('Invalid Permissions', { provider: 'whmcs', action: 'GetPayMethods', kind: 'permission_denied' });
    });
    expect(p.status).toBe('disabled');
  });
  it('recurso ajeno → mensaje genérico; se audita si no lo auditó ya un guarda común', async () => {
    const r = await runAction(ctx(new Date()), { action: 'x', targetType: 'payment' }, async () => {
      throw new NotOwnedError('setupintent', 'seti_x');
    });
    expect(r).toEqual({ status: 'error', message: 'No encontramos ese elemento en tu cuenta.' });
    expect(audits[0]).toMatchObject({ action: 'security.ownership_denied', result: 'denied', targetType: 'setupintent' });
    audits.length = 0;
    await runAction(ctx(new Date()), { action: 'x', targetType: 'invoice' }, async () => {
      throw new NotOwnedError('invoice', 1);
    });
    expect(audits).toHaveLength(0);
  });
  it('errores de negocio y límite de uso', async () => {
    const r = await runAction(ctx(new Date()), { action: 'x', targetType: 'invoice' }, async () => {
      throw new CuentaError('No tienes saldo a favor para aplicar.');
    });
    expect(r).toEqual({ status: 'error', message: 'No tienes saldo a favor para aplicar.' });
    limited = true;
    const fn = vi.fn(async () => ({ message: 'hecho' }));
    const l = await runAction(ctx(new Date()), { action: 'x', targetType: 'invoice' }, fn);
    expect(l.status).toBe('error');
    expect(fn).not.toHaveBeenCalled();
  });
  it('un fallo inesperado no enseña detalles', async () => {
    const r = await runAction(ctx(new Date()), { action: 'x', targetType: 'invoice' }, async () => {
      throw new Error('SELECT * FROM secretos');
    });
    expect(r.status).toBe('error');
    expect(JSON.stringify(r)).not.toContain('secretos');
  });
});
