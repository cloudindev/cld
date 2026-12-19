import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AuditEntry } from '../audit';
import { resetEnvCache } from '../env';
import type { PanelContext } from '../panel/context';
import { billing, registrar, resetProviders } from '../providers';
import { runDomainOp } from './mutations';

// Acciones del área con los proveedores SIMULADOS (USE_MOCK_PROVIDERS=true). Lo importante:
//  - un cliente no puede tocar el dominio de otro (9002 tiene taller-otro-demo.es);
//  - las acciones sensibles piden re-autenticación;
//  - con las escrituras apagadas se responde «todavía no disponible» sin tocar nada.

const OWN = 'panaderia-espiga-demo.es'; // 9001 · DonDominio · NS de Cloudin (zona en Plesk)
const FOREIGN = 'taller-otro-demo.es'; // 9002

function ctxFor(clientId: number, reauth = true): PanelContext {
  return { accountId: `acc-${clientId}`, sessionId: `ses-${clientId}`, clientId, whmcsUserId: null, email: 'x@cloudin.test', displayName: null, source: 'mock', totpEnabled: false, reauthAt: reauth ? new Date() : null };
}

// La auditoría se captura (sin base de datos) para comprobar qué se guarda.
const audited = vi.hoisted(() => [] as AuditEntry[]);
vi.mock('../audit', () => ({ audit: async (entry: AuditEntry) => void audited.push(entry) }));

const saved = { ...process.env };
beforeEach(() => {
  audited.length = 0;
  process.env.USE_MOCK_PROVIDERS = 'true';
  delete process.env.MOCK_WRITES_DISABLED;
  delete process.env.DATABASE_URL;
  resetEnvCache();
  resetProviders();
});
afterEach(() => {
  process.env = { ...saved };
  resetEnvCache();
  resetProviders();
});

describe('propiedad: otro cliente no puede', () => {
  it.each([
    ['nameservers', { nameservers: ['ns1.evil.example', 'ns2.evil.example'] }],
    ['authcode', {}],
    ['lock', { locked: 'false' }],
    ['record.add', { type: 'A', host: 'www', value: '203.0.113.9', ttl: '3600' }],
    ['autorenew', { enabled: 'false' }],
    ['contacts', { role: 'owner', contact: {} }],
  ])('%s sobre un dominio ajeno → not_found, sin cambios', async (op, input) => {
    const before = await registrar('dondominio').getInfo(FOREIGN);
    const r = await runDomainOp(ctxFor(9001), op, FOREIGN, input);
    expect(r).toMatchObject({ ok: false, code: 'not_found' });
    expect(r.authCode).toBeUndefined();
    expect(await registrar('dondominio').getInfo(FOREIGN)).toEqual(before);
  });

  it('nombres manipulados no pasan del guarda', async () => {
    for (const raw of ['../taller-otro-demo.es', 'TALLER-OTRO-DEMO.ES', `${OWN}/../${FOREIGN}`, 'x'.repeat(400), null, 42]) {
      const r = await runDomainOp(ctxFor(9001), 'authcode', raw, {});
      expect(r.ok).toBe(false);
      expect(r.authCode).toBeUndefined();
    }
  });

  it('el intento queda auditado como denegado', async () => {
    await runDomainOp(ctxFor(9001), 'authcode', FOREIGN, {});
    expect(audited).toEqual([expect.objectContaining({ action: 'security.ownership_denied', result: 'denied', whmcsClientId: 9001 })]);
  });

  it('su dueño sí puede (9002 ve su authcode) y el código no se audita', async () => {
    const r = await runDomainOp(ctxFor(9002), 'authcode', FOREIGN, {});
    expect(r.ok).toBe(true);
    expect(r.authCode).toMatch(/^DEMO-/);
    expect(audited).toEqual([expect.objectContaining({ action: 'dominio.authcode.ver', result: 'success', targetType: 'domain' })]);
    expect(JSON.stringify(audited)).not.toContain(r.authCode!);
  });
});

describe('acciones sensibles', () => {
  it('authcode, NS, contactos y desbloqueo piden re-autenticación', async () => {
    const ctx = ctxFor(9001, false);
    for (const [op, input] of [['authcode', {}], ['nameservers', { nameservers: ['ns1.cloudinhosting.com', 'ns2.cloudinhosting.com'] }], ['lock', { locked: 'false' }], ['zone.reset', { confirm: 'RESTAURAR' }]] as const) {
      expect(await runDomainOp(ctx, op, OWN, input), op).toMatchObject({ ok: false, code: 'reauth' });
    }
    // Bloquear no es sensible.
    expect(await runDomainOp(ctx, 'lock', OWN, { locked: 'true' })).toMatchObject({ ok: true });
  });

  it('con re-autenticación reciente: cambia los NS en el registrador', async () => {
    const r = await runDomainOp(ctxFor(9001), 'nameservers', OWN, { nameservers: ['NS1.example.net', 'ns2.example.net.'] });
    expect(r).toMatchObject({ ok: true });
    expect(await registrar('dondominio').getNameservers(OWN)).toEqual(['ns1.example.net', 'ns2.example.net']);
  });
});

describe('validación y casos del área', () => {
  it('entradas no válidas no llegan al proveedor', async () => {
    expect(await runDomainOp(ctxFor(9001), 'nameservers', OWN, { nameservers: ['solo-uno.example'] })).toMatchObject({ ok: false, code: 'invalid' });
    expect(await runDomainOp(ctxFor(9001), 'record.add', OWN, { type: 'A', host: 'www', value: '999.1.1.1' })).toMatchObject({ ok: false, code: 'invalid', fields: { value: expect.any(String) } });
    expect(await runDomainOp(ctxFor(9001), 'record.add', OWN, { type: 'CNAME', host: '@', value: 'x.example.com' })).toMatchObject({ ok: false, code: 'invalid' });
    expect(await runDomainOp(ctxFor(9001), 'zone.reset', OWN, { confirm: 'si' })).toMatchObject({ ok: false, code: 'invalid' });
    expect(await runDomainOp(ctxFor(9001), 'borrar-todo', OWN, {})).toMatchObject({ ok: false, code: 'invalid' });
  });

  it('zona: añadir, cambiar y borrar un registro; plantilla de Google', async () => {
    const ctx = ctxFor(9001);
    expect(await runDomainOp(ctx, 'record.add', OWN, { type: 'TXT', host: 'prueba', value: '"hola mundo"', ttl: '600' })).toMatchObject({ ok: true });
    const { resolveZone } = await import('./zone');
    const domain = (await billing().listDomains(9001)).find(d => d.domain === OWN)!;
    const zone = await resolveZone(domain);
    expect(zone.provider.kind).toBe('plesk');
    const added = (await zone.provider.listRecords(OWN)).find(r => r.host === 'prueba')!;
    expect(added.value).toBe('hola mundo');
    expect(await runDomainOp(ctx, 'record.update', OWN, { id: added.id, type: 'TXT', host: 'prueba', value: 'adiós', ttl: '600' })).toMatchObject({ ok: true });
    expect(await runDomainOp(ctx, 'record.delete', OWN, { id: added.id })).toMatchObject({ ok: true });
    expect(await runDomainOp(ctx, 'record.delete', OWN, { id: 'no-existe' })).toMatchObject({ ok: false, code: 'not_found' });

    expect(await runDomainOp(ctx, 'zone.template', OWN, { template: 'google-workspace' })).toMatchObject({ ok: true });
    const mx = (await zone.provider.listRecords(OWN)).filter(r => r.type === 'MX');
    expect(mx.map(r => r.value)).toEqual(['smtp.google.com']);
  });

  it('registrador desconocido y DNS externo: explicación, nada de botones falsos', async () => {
    const ctx = ctxFor(9001);
    const r1 = await runDomainOp(ctx, 'authcode', 'espiga-demo.org', {});
    expect(r1).toMatchObject({ ok: false, code: 'unsupported' });
    expect(r1.error).toContain('abre un ticket');
    const r2 = await runDomainOp(ctx, 'record.add', 'espiga-demo.org', { type: 'A', host: 'www', value: '192.0.2.1' });
    expect(r2).toMatchObject({ ok: false, code: 'unsupported' });
    expect(r2.error).toContain('fuera de Cloudin');
  });

  it('dinahosting no tiene DNSSEC: «no disponible»', async () => {
    const r = await runDomainOp(ctxFor(9001), 'ds.add', 'blog-espiga-demo.com', { keyTag: '257', algorithm: '13', digestType: '2', digest: 'A'.repeat(64) });
    expect(r).toMatchObject({ ok: false, code: 'unsupported' });
  });

  it('renovar genera factura en WHMCS', async () => {
    const r = await runDomainOp(ctxFor(9001), 'renew', OWN, { years: '2' });
    expect(r.ok).toBe(true);
    expect(r.invoiceId).toEqual(expect.any(Number));
  });

  it('con las escrituras apagadas: «todavía no disponible» y nada cambia', async () => {
    process.env.MOCK_WRITES_DISABLED = 'true';
    resetEnvCache();
    resetProviders();
    const before = await registrar('dondominio').getNameservers(OWN);
    const r = await runDomainOp(ctxFor(9001), 'nameservers', OWN, { nameservers: ['ns1.example.net', 'ns2.example.net'] });
    expect(r).toMatchObject({ ok: false, code: 'writes_disabled' });
    expect(await registrar('dondominio').getNameservers(OWN)).toEqual(before);
    // Leer el authcode no es una escritura.
    expect((await runDomainOp(ctxFor(9001), 'authcode', OWN, {})).ok).toBe(true);
  });
});
