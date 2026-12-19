import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';

// Revisión de seguridad 2026-12-19: el cliente A (9001) intenta leer o cambiar lo del cliente B (9002) en
// cada área, con los proveedores SIMULADOS y los guardas de verdad (solo la sesión, la auditoría y los
// límites de uso se sustituyen). Complementa las pruebas de cada área (webcloud/actions.test.ts,
// soporte/actions.test.ts, dominios/mutations.test.ts, baremetal/operations.test.ts, compra/*.test.ts).

const session = vi.hoisted(() => ({ clientId: 9001, reauthAt: new Date() as Date | null }));
const audits = vi.hoisted(() => [] as { action: string; result: string; targetType?: string | null }[]);

vi.mock('../panel/context', () => {
  class UnauthenticatedError extends Error {}
  const ctx = () => ({ accountId: `acc-${session.clientId}`, sessionId: `ses-${session.clientId}`, clientId: session.clientId, whmcsUserId: null, email: `c${session.clientId}@cloudin.test`, displayName: null, source: 'mock' as const, totpEnabled: false, reauthAt: session.reauthAt });
  return { UnauthenticatedError, requireActionContext: vi.fn(async () => ctx()), requirePanelContext: vi.fn(async () => ctx()), panelContext: vi.fn(async () => ctx()) };
});
vi.mock('../audit', () => ({ audit: vi.fn(async (e: { action: string; result: string; targetType?: string | null }) => void audits.push(e)) }));
vi.mock('../security/limits', () => ({ enforceRateLimit: vi.fn(async () => undefined), clearRateLimit: vi.fn(async () => undefined) }));

import { resetEnvCache } from '../env';
import { billing, dns, hosting, registrar, resetProviders } from '../providers';
import type { Domain } from '../providers/billing/types';
import { isManageableDomainStatus } from '../guards/ownership-core';
import * as account from '../cuenta/actions/account';
import * as payActions from '../cuenta/actions/billing';
import { IDLE } from '../cuenta/state';
import * as webcloud from '../webcloud/actions';
import { closeTicketFor, replyToTicket } from '../soporte/actions';
import { runDomainOp } from '../dominios/mutations';
import type { PanelContext } from '../panel/context';

const A = 9001;
const B = 9002;
const B_DOMAIN = 'taller-otro-demo.es';
const B_SERVICE = 6101;

function form(fields: Record<string, string>): FormData {
  const f = new FormData();
  for (const [k, v] of Object.entries(fields)) f.append(k, v);
  return f;
}

function ctxOf(clientId: number): PanelContext {
  return { accountId: `acc-${clientId}`, sessionId: `ses-${clientId}`, clientId, whmcsUserId: null, email: `c${clientId}@cloudin.test`, displayName: null, source: 'mock', totpEnabled: false, reauthAt: new Date() };
}

const denied = () => audits.filter(a => a.action === 'security.ownership_denied' && a.result === 'denied');
const saved = { ...process.env };

beforeEach(() => {
  process.env.USE_MOCK_PROVIDERS = 'true';
  delete process.env.MOCK_WRITES_DISABLED;
  delete process.env.DATABASE_URL;
  resetEnvCache();
  resetProviders();
  session.clientId = A;
  session.reauthAt = new Date();
  audits.length = 0;
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
});

afterAll(() => {
  process.env = saved;
  resetEnvCache();
  resetProviders();
  vi.restoreAllMocks();
});

/** Un contacto y una forma de pago del cliente B (el simulado no trae ninguno de serie). */
async function seedB() {
  const b = billing();
  const details = await b.getClientDetails(B);
  const { contactId } = await b.addContact(B, { firstName: 'Ana', lastName: 'Ajena', companyName: null, email: 'ajena@cloudin.test', address1: details.address1, address2: null, city: details.city, state: details.state, postcode: details.postcode, country: 'ES', phoneNumber: null, taxId: null });
  const { payMethodId } = await b.addPayMethod(B, { type: 'bank_account', accountHolder: 'Mario Otro', bankName: 'Banco Demo', iban: 'ES9121000418450200051332' });
  const invoiceId = (await b.listInvoices(B)).invoices[0]?.invoiceId;
  return { contactId, payMethodId, invoiceId };
}

describe('Inicio › cuenta: facturas, contactos y formas de pago de otro cliente', () => {
  it('pagar (tarjeta, saldo, guardada) una factura de B: «no encontrado», auditado y sin cobrar', async () => {
    const { invoiceId } = await seedB();
    expect(invoiceId).toBeDefined();
    const capture = vi.spyOn(billing(), 'capturePayment');
    const credit = vi.spyOn(billing(), 'applyCredit');
    for (const action of [payActions.startCardPaymentAction, payActions.payWithSavedCardAction, payActions.applyCreditAction]) {
      const r = await action(IDLE as never, form({ invoiceId: String(invoiceId) }));
      expect(r).toMatchObject({ status: 'error', message: 'No encontramos ese elemento en tu cuenta.' });
    }
    expect(capture).not.toHaveBeenCalled();
    expect(credit).not.toHaveBeenCalled();
    expect(denied().filter(a => a.targetType === 'invoice')).toHaveLength(3);
  });

  it('borrar o cambiar un contacto de B: no se toca', async () => {
    const { contactId } = await seedB();
    const del = await account.deleteContactAction(IDLE, form({ contactId: String(contactId), confirm: 'yes' }));
    expect(del).toMatchObject({ status: 'error', message: 'No encontramos ese elemento en tu cuenta.' });
    const valid = { firstName: 'Intruso', lastName: 'Demo', companyName: '', email: 'intruso@cloudin.test', address1: 'Calle Falsa 1', address2: '', city: 'Oviedo', state: 'Asturias', postcode: '33001', country: 'ES', phoneNumber: '', taxId: '' };
    const upd = await account.saveContactAction(IDLE as never, form({ ...valid, contactId: String(contactId) }));
    expect(upd.status).toBe('error');
    const still = (await billing().listContacts(B)).find(c => c.contactId === contactId);
    expect(still).toMatchObject({ firstName: 'Ana', lastName: 'Ajena' });
  });

  it('predeterminar o borrar una forma de pago de B: no se toca', async () => {
    const { payMethodId } = await seedB();
    const remove = vi.spyOn(billing(), 'deletePayMethod');
    const update = vi.spyOn(billing(), 'updatePayMethod');
    expect(await payActions.setDefaultPayMethodAction(IDLE, form({ payMethodId: String(payMethodId) }))).toMatchObject({ status: 'error' });
    expect(await payActions.removePayMethodAction(IDLE, form({ payMethodId: String(payMethodId), confirm: 'yes' }))).toMatchObject({ status: 'error' });
    expect(remove).not.toHaveBeenCalled();
    expect(update).not.toHaveBeenCalled();
    expect((await billing().listPayMethods(B)).some(p => p.payMethodId === payMethodId)).toBe(true);
  });

  it('el PDF de una factura de B responde 404 (Route Handler)', async () => {
    const { invoiceId } = await seedB();
    const { GET } = await import('../../app/panel/(inicio)/facturas/[id]/pdf/route');
    const { NextRequest } = await import('next/server');
    const r = await GET(new NextRequest(`http://localhost/panel/facturas/${invoiceId}/pdf/`), { params: Promise.resolve({ id: String(invoiceId) }) });
    expect(r.status).toBe(404);
    expect(await r.text()).not.toContain('Mario');
  });
});

describe('Web Cloud: alojamiento, FTP, bases de datos y WordPress de otro cliente', () => {
  it('cualquier acción con el servicio de B → «no encontrado» sin llamar a Plesk', async () => {
    const h = hosting();
    const spies = (['createFtpUser', 'deleteFtpUser', 'updateFtpUser', 'createDatabase', 'deleteDatabaseUser', 'updateWordPress', 'createBackup', 'issueLetsEncrypt', 'setForceHttps'] as const).map(m => vi.spyOn(h, m));
    const sid = String(B_SERVICE);
    const attempts = [
      webcloud.createFtpUser(form({ serviceId: sid, login: 'intruso', password: 'Clave-Segura-2026', home: '/httpdocs' })),
      webcloud.deleteFtpUser(form({ serviceId: sid, login: 'tallerotro' })),
      webcloud.changeFtpPassword(form({ serviceId: sid, login: 'tallerotro', password: 'Clave-Segura-2026' })),
      webcloud.createDatabase(form({ serviceId: sid, name: 'robada' })),
      webcloud.deleteDatabaseUser(form({ serviceId: sid, userId: '1' })),
      webcloud.updateWordPress(form({ serviceId: sid, instanceId: '1' })),
      webcloud.createBackup(form({ serviceId: sid })),
      webcloud.issueLetsEncrypt(form({ serviceId: sid, domains: B_DOMAIN, email: 'x@cloudin.test' })),
      webcloud.setForceHttps(form({ serviceId: sid, enabled: 'on' })),
      webcloud.changeHostingPassword(form({ serviceId: sid, password: 'Clave-Segura-2026', confirm: 'Clave-Segura-2026' })),
    ];
    for (const r of await Promise.all(attempts)) expect(r).toMatchObject({ status: 'error', message: 'No encontramos ese alojamiento en tu cuenta.' });
    for (const spy of spies) expect(spy).not.toHaveBeenCalled();
  });

  it('con su propio alojamiento no puede alcanzar el usuario de base de datos de otra suscripción', async () => {
    const foreignUsers = await hosting().listDatabaseUsers({ serverId: 1, domain: B_DOMAIN, systemUser: 'tallerotro' });
    for (const u of foreignUsers) {
      const r = await webcloud.deleteDatabaseUser(form({ serviceId: '5101', userId: String(u.id) }));
      expect(r.status).toBe('error');
    }
    expect(await hosting().listDatabaseUsers({ serverId: 1, domain: B_DOMAIN, systemUser: 'tallerotro' })).toHaveLength(foreignUsers.length);
  });
});

describe('Dominios: el dominio, su registrador y su zona DNS', () => {
  it('zona DNS de B: ni añadir, ni cambiar, ni borrar registros', async () => {
    const before = await dns('plesk').listRecords(B_DOMAIN);
    const target = before.find(r => !r.readOnly)!;
    for (const [op, input] of [
      ['record.add', { type: 'A', host: 'pirata', value: '203.0.113.66', ttl: '3600' }],
      ['record.update', { id: target.id, type: 'A', host: 'www', value: '203.0.113.66', ttl: '3600' }],
      ['record.delete', { id: target.id }],
      ['zone.reset', { confirm: 'RESTAURAR' }],
    ] as const) {
      expect(await runDomainOp(ctxOf(A), op, B_DOMAIN, input), op).toMatchObject({ ok: false, code: 'not_found' });
    }
    expect(await dns('plesk').listRecords(B_DOMAIN)).toEqual(before);
  });

  // Ataque: A hace un pedido (sin pagar) de transferencia o registro del dominio de B. WHMCS crea una fila
  // «Pending…» del dominio en la cuenta de A, con DonDominio como registrador y los NS de Cloudin. Antes de
  // la revisión, con esa fila A veía el authcode y cambiaba los NS, los contactos o la zona de Plesk de B.
  it.each(['Pending', 'Pending Transfer', 'Pending Registration', 'Cancelled', 'Transferred Away', 'Fraud', 'Expired'])(
    'una fila «%s» del dominio de B en la cuenta de A no da acceso al registrador ni a la zona',
    async status => {
      const real = (await billing().listDomains(B))[0]!;
      const hijack: Domain = { ...real, clientId: A, domainId: 99_001, status };
      const list = billing().listDomains.bind(billing());
      vi.spyOn(billing(), 'listDomains').mockImplementation(async clientId => (clientId === A ? [...(await list(A)), hijack] : list(clientId)));
      const info = await registrar('dondominio').getInfo(B_DOMAIN);
      const zone = await dns('plesk').listRecords(B_DOMAIN);
      const getAuth = vi.spyOn(registrar('dondominio'), 'getAuthCode');

      for (const [op, input] of [
        ['authcode', {}],
        ['nameservers', { nameservers: ['ns1.evil.example', 'ns2.evil.example'] }],
        ['lock', { locked: 'false' }],
        ['contacts', { role: 'owner', contact: { firstName: 'Pirata', lastName: 'Demo', email: 'p@evil.example', address1: 'C 1', city: 'X', state: 'X', postcode: '33001', country: 'ES', phoneNumber: '+34.600000000' } }],
        ['record.add', { type: 'MX', host: '@', value: 'mx.evil.example', priority: '1', ttl: '3600' }],
        ['zone.reset', { confirm: 'RESTAURAR' }],
      ] as const) {
        const r = await runDomainOp(ctxOf(A), op, B_DOMAIN, input);
        expect(r.ok, `${status} ${op}`).toBe(false);
        expect(r.authCode).toBeUndefined();
      }
      expect(getAuth).not.toHaveBeenCalled();
      expect(await registrar('dondominio').getInfo(B_DOMAIN)).toEqual(info);
      expect(await dns('plesk').listRecords(B_DOMAIN)).toEqual(zone);
    },
  );

  it('regla: solo activo, gracia o redención llegan al proveedor', () => {
    for (const s of ['Active', 'active', ' Grace ', 'Redemption']) expect(isManageableDomainStatus(s), s).toBe(true);
    for (const s of ['Pending', 'Pending Transfer', 'Pending Registration', 'Cancelled', 'Transferred Away', 'Fraud', 'Expired', '', null, undefined]) expect(isManageableDomainStatus(s), String(s)).toBe(false);
  });
});

describe('Soporte: tickets de otro cliente', () => {
  it('ni responder ni cerrar un ticket de B', async () => {
    const reply = vi.spyOn(billing(), 'replyTicket');
    const close = vi.spyOn(billing(), 'closeTicket');
    const r1 = await replyToTicket(ctxOf(A), 703, { message: 'Hola, soy otro cliente.', files: [] });
    const r2 = await closeTicketFor(ctxOf(A), 703);
    expect(r1).toMatchObject({ ok: false, reason: 'not_found' });
    expect(r2).toMatchObject({ ok: false, reason: 'not_found' });
    expect(reply).not.toHaveBeenCalled();
    expect(close).not.toHaveBeenCalled();
    expect((await billing().getTicket(703))?.status).not.toBe('Closed');
  });
});
