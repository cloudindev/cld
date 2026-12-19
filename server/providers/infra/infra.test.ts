import { describe, expect, it } from 'vitest';
import { isProviderError } from '../errors';
import { buildInfra, infraConfig } from './config';
import { MockInfra } from './mock';
import { NoInfra } from './none';

const ref = { serviceId: 5202, kind: 'vps' as const, hostname: 'kvm.espiga-demo.es', ip: '198.51.100.20' };

describe('configuración de INFRA_PROVIDER', () => {
  it('por defecto none; mock con USE_MOCK_PROVIDERS; el valor explícito manda', () => {
    expect(infraConfig({})).toEqual({ provider: 'none', writeEnabled: false });
    expect(infraConfig({ USE_MOCK_PROVIDERS: 'true' })).toEqual({ provider: 'mock', writeEnabled: true });
    expect(infraConfig({ USE_MOCK_PROVIDERS: 'true', INFRA_PROVIDER: 'none' }).provider).toBe('none');
    expect(infraConfig({ INFRA_PROVIDER: 'mock', MOCK_WRITES_DISABLED: 'true' })).toEqual({ provider: 'mock', writeEnabled: false });
    // «false» no enciende nada (interruptor estricto).
    expect(infraConfig({ INFRA_PROVIDER: 'none', INFRA_WRITE_ENABLED: 'false' }).writeEnabled).toBe(false);
    expect(() => infraConfig({ INFRA_PROVIDER: 'proxmox' })).toThrow(/INFRA_PROVIDER/);
    expect(buildInfra({ provider: 'none', writeEnabled: false })).toBeInstanceOf(NoInfra);
  });
});

describe('sin proveedor', () => {
  it('no gestiona ninguna máquina y todo lo demás es not_configured', async () => {
    const p = new NoInfra();
    expect(await p.getServer()).toBeNull();
    const error = await p.power().catch(e => e);
    expect(isProviderError(error) && error.kind).toBe('not_configured');
  });
});

describe('simulado', () => {
  it('solo conoce sus máquinas y con su tipo', async () => {
    const m = new MockInfra();
    expect(await m.getServer(ref)).toMatchObject({ powerState: 'running', capabilities: expect.arrayContaining(['snapshots']) });
    expect(await m.getServer({ ...ref, kind: 'dedicated' })).toBeNull();
    expect(await m.getServer({ ...ref, serviceId: 5201 })).toBeNull();
    expect(await m.getServer({ ...ref, serviceId: 6101 })).toBeNull();
  });

  it('con las escrituras apagadas no cambia nada', async () => {
    const m = new MockInfra({ writeEnabled: false });
    const error = await m.power(ref, 'stop').catch(e => e);
    expect(isProviderError(error) && error.kind).toBe('writes_disabled');
    expect((await m.getServer(ref))?.powerState).toBe('running');
  });

  it('el dedicado no tiene snapshots', async () => {
    const m = new MockInfra();
    const error = await m.listSnapshots({ ...ref, serviceId: 5203, kind: 'dedicated' }).catch(e => e);
    expect(isProviderError(error) && error.kind).toBe('unsupported');
  });
});
