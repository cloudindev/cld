import { beforeEach, describe, expect, it, vi } from 'vitest';

// Acciones de Web Cloud de punta a punta con los proveedores SIMULADOS (WHMCS y Plesk en memoria), la
// sesión, la auditoría y los límites de uso sustituidos. Lo importante: un cliente no puede leer ni tocar
// el alojamiento, los buzones ni las bases de datos de otro, y las acciones sensibles piden confirmar.

const session = vi.hoisted(() => ({ clientId: 9001, reauthAt: null as Date | null }));
const audits = vi.hoisted(() => [] as { action: string; result: string; targetType?: string }[]);

vi.mock('../panel/context', () => {
  class UnauthenticatedError extends Error {}
  const ctx = () => ({ accountId: `acc-${session.clientId}`, sessionId: 's1', clientId: session.clientId, whmcsUserId: null, email: 'demo@cloudin.test', displayName: null, source: 'mock' as const, totpEnabled: false, reauthAt: session.reauthAt });
  return { UnauthenticatedError, requireActionContext: vi.fn(async () => ctx()), requirePanelContext: vi.fn(async () => ctx()), panelContext: vi.fn(async () => ctx()) };
});
vi.mock('../audit', () => ({ audit: vi.fn(async (e: { action: string; result: string; targetType?: string }) => void audits.push(e)) }));
vi.mock('../security/limits', () => ({ enforceRateLimit: vi.fn(async () => undefined) }));

import { resetEnvCache } from '../env';
import { hosting, resetProviders } from '../providers';
import * as actions from './actions';

function form(fields: Record<string, string | string[]>): FormData {
  const f = new FormData();
  for (const [k, v] of Object.entries(fields)) for (const x of Array.isArray(v) ? v : [v]) f.append(k, x);
  return f;
}

const OWN = { serviceId: '5101', domain: 'panaderia-espiga-demo.es', serverId: 3 };
const FOREIGN = { serviceId: '6101', domain: 'taller-otro-demo.es', serverId: 1 };

beforeEach(() => {
  process.env.USE_MOCK_PROVIDERS = 'true';
  delete process.env.MOCK_WRITES_DISABLED;
  delete process.env.DATABASE_URL;
  resetEnvCache();
  resetProviders();
  session.clientId = 9001;
  session.reauthAt = null;
  audits.length = 0;
});

describe('propiedad: un cliente no toca lo de otro', () => {
  it('crear un buzón en el alojamiento de otro cliente: «no encontrado», auditado y sin llamar a Plesk', async () => {
    const spy = vi.spyOn(hosting(), 'createMailbox');
    const r = await actions.createMailbox(form({ serviceId: FOREIGN.serviceId, localPart: 'intruso', password: 'Clave-Segura-2026', quotaMb: '' }));
    expect(r).toMatchObject({ status: 'error', message: 'No encontramos ese alojamiento en tu cuenta.' });
    expect(spy).not.toHaveBeenCalled();
    expect(audits).toContainEqual(expect.objectContaining({ action: 'security.ownership_denied', result: 'denied' }));
    expect((await hosting().listMailboxes({ serverId: FOREIGN.serverId, domain: FOREIGN.domain })).some(m => m.address.startsWith('intruso@'))).toBe(false);
  });

  it('el otro cliente (9002) tampoco puede tocar el alojamiento de la demo', async () => {
    session.clientId = 9002;
    session.reauthAt = new Date();
    const r = await actions.deleteMailbox(form({ serviceId: OWN.serviceId, address: `info@${OWN.domain}` }));
    expect(r.status).toBe('error');
    expect(await hosting().listMailboxes({ serverId: OWN.serverId, domain: OWN.domain })).toHaveLength(2);
  });

  it('con su propio servicio no puede apuntar a un buzón de otro dominio', async () => {
    session.reauthAt = new Date();
    const r = await actions.changeMailboxPassword(form({ serviceId: OWN.serviceId, address: `info@${FOREIGN.domain}`, password: 'Clave-Segura-2026' }));
    expect(r).toMatchObject({ status: 'error', message: 'No encontramos ese elemento en este alojamiento.' });
  });

  it('ids sin validar o de otra sección: no encontrado', async () => {
    for (const id of ['abc', '-1', '5101; DROP', '5201', '']) {
      const r = await actions.createDatabase(form({ serviceId: id, name: 'tienda' }));
      expect(r.status, id).toBe('error');
    }
  });

  it('base de datos de otro alojamiento (id que existe en el servidor): no se borra', async () => {
    session.reauthAt = new Date();
    // El 1 es la base de datos del blog (5102); se intenta borrar desde el alojamiento 5101 con otra id.
    const r = await actions.deleteDatabase(form({ serviceId: OWN.serviceId, databaseId: '999' }));
    expect(r).toMatchObject({ status: 'error', message: 'No encontramos ese elemento en este alojamiento.' });
    expect(audits.at(-1)).toMatchObject({ action: 'webcloud.bd.borrar', result: 'failure' });
  });
});

describe('acciones', () => {
  it('crear un buzón: validación, alta y auditoría', async () => {
    const bad = await actions.createMailbox(form({ serviceId: OWN.serviceId, localPart: '.mal', password: 'corta', quotaMb: '' }));
    expect(bad.status).toBe('error');
    expect(Object.keys(bad.fieldErrors ?? {})).toEqual(expect.arrayContaining(['localPart']));
    const r = await actions.createMailbox(form({ serviceId: OWN.serviceId, localPart: 'Ventas', password: 'Clave-Segura-2026', quotaMb: '1024' }));
    expect(r).toMatchObject({ status: 'ok' });
    expect((await hosting().listMailboxes({ serverId: 3, domain: OWN.domain })).find(m => m.address === `ventas@${OWN.domain}`)?.quotaMb).toBe(1024);
    expect(audits.at(-1)).toMatchObject({ action: 'webcloud.buzon.crear', result: 'success', targetType: 'mailbox' });
    expect(JSON.stringify(audits)).not.toContain('Clave-Segura-2026');
  });

  it('borrar un buzón pide confirmar la identidad', async () => {
    const f = form({ serviceId: OWN.serviceId, address: `pedidos@${OWN.domain}` });
    expect(await actions.deleteMailbox(f)).toMatchObject({ status: 'error', needsReauth: true });
    expect(await hosting().listMailboxes({ serverId: 3, domain: OWN.domain })).toHaveLength(2);
    session.reauthAt = new Date();
    expect(await actions.deleteMailbox(f)).toMatchObject({ status: 'ok' });
    expect(await hosting().listMailboxes({ serverId: 3, domain: OWN.domain })).toHaveLength(1);
    session.reauthAt = new Date(Date.now() - 11 * 60_000);
    expect(await actions.deleteMailbox(form({ serviceId: OWN.serviceId, address: `info@${OWN.domain}` }))).toMatchObject({ needsReauth: true });
  });

  it('alias, reenvío y autorrespuesta', async () => {
    const address = `info@${OWN.domain}`;
    // Desviar todo el correo a otra dirección da acceso al buzón: pide confirmar la identidad.
    expect(await actions.updateMailboxForwarding(form({ serviceId: OWN.serviceId, address, enabled: 'on', addresses: 'yo@example.org' }))).toMatchObject({ needsReauth: true });
    session.reauthAt = new Date();
    expect(await actions.updateMailboxAliases(form({ serviceId: OWN.serviceId, address, aliases: 'hola, ventas, info' }))).toMatchObject({ status: 'ok' });
    expect(await actions.updateMailboxForwarding(form({ serviceId: OWN.serviceId, address, enabled: 'on', addresses: '' }))).toMatchObject({ status: 'error', fieldErrors: { addresses: 'Escribe al menos una dirección.' } });
    expect(await actions.updateMailboxForwarding(form({ serviceId: OWN.serviceId, address, enabled: 'on', addresses: 'yo@example.org' }))).toMatchObject({ status: 'ok' });
    expect(await actions.updateMailboxAutoresponder(form({ serviceId: OWN.serviceId, address, enabled: 'on', subject: 'Cerrado', text: 'Volvemos el lunes' }))).toMatchObject({ status: 'ok' });
    const m = (await hosting().listMailboxes({ serverId: 3, domain: OWN.domain })).find(x => x.address === address)!;
    expect(m.aliases).toEqual([`hola@${OWN.domain}`, `ventas@${OWN.domain}`]);
    expect(m.forwarding).toMatchObject({ enabled: true, addresses: ['yo@example.org'] });
    expect(m.autoresponder).toMatchObject({ enabled: true, text: 'Volvemos el lunes' });
  });

  it('PHP: solo versiones disponibles', async () => {
    const base = { serviceId: OWN.serviceId, memoryLimit: '512M', maxExecutionTime: '120', uploadMaxFilesize: '128M', postMaxSize: '128M' };
    expect(await actions.updatePhpSettings(form({ ...base, version: '5.6' }))).toMatchObject({ status: 'error' });
    expect(await actions.updatePhpSettings(form({ ...base, version: '8.3' }))).toMatchObject({ status: 'ok' });
    expect((await hosting().getPhpSettings({ serverId: 3, domain: OWN.domain })).version).toBe('8.3');
  });

  it('plan de solo correo (5103): también se gestiona', async () => {
    const r = await actions.createMailbox(form({ serviceId: '5103', localPart: 'nominas', password: 'Clave-Segura-2026', quotaMb: '' }));
    expect(r.status).toBe('ok');
  });

  it('contraseña del alojamiento (WHMCS ModuleChangePw): sensible y con repetición', async () => {
    expect(await actions.changeHostingPassword(form({ serviceId: OWN.serviceId, password: 'Clave-Segura-2026', confirm: 'Clave-Segura-2026' }))).toMatchObject({ needsReauth: true });
    session.reauthAt = new Date();
    expect(await actions.changeHostingPassword(form({ serviceId: OWN.serviceId, password: 'Clave-Segura-2026', confirm: 'otra' }))).toMatchObject({ status: 'error', fieldErrors: { confirm: 'Las dos contraseñas no coinciden.' } });
    expect(await actions.changeHostingPassword(form({ serviceId: OWN.serviceId, password: 'Clave-Segura-2026', confirm: 'Clave-Segura-2026' }))).toMatchObject({ status: 'ok' });
    expect(audits.at(-1)).toMatchObject({ action: 'webcloud.alojamiento.contrasena', result: 'success' });
  });

  it("Let's Encrypt: solo dominios del alojamiento", async () => {
    expect(await actions.issueLetsEncrypt(form({ serviceId: OWN.serviceId, domains: [OWN.domain], includeWww: 'on', email: 'demo@cloudin.test' }))).toMatchObject({ status: 'ok' });
    expect(await actions.issueLetsEncrypt(form({ serviceId: OWN.serviceId, domains: [], email: 'demo@cloudin.test' }))).toMatchObject({ status: 'error' });
  });

  it('con las escrituras apagadas: aviso «todavía no disponible» y auditoría «skipped»', async () => {
    process.env.MOCK_WRITES_DISABLED = 'true';
    resetProviders();
    session.reauthAt = new Date();
    const r = await actions.createFtpUser(form({ serviceId: OWN.serviceId, login: 'nuevo_ftp', password: 'Clave-Segura-2026', home: '/httpdocs' }));
    expect(r).toMatchObject({ status: 'error', writesDisabled: true });
    expect(audits.at(-1)).toMatchObject({ action: 'webcloud.ftp.crear', result: 'skipped' });
  });
});
