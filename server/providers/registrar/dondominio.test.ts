import { beforeEach, describe, expect, it, vi } from 'vitest';
import { kindOf } from '../../dominios/test-errors';
import { isProviderError } from '../errors';
import { classifyDonDominioError } from './dondominio-api';
import { clearDonDominioCheckCache, contactFields, createDonDominioRegistrar, DonDominioRegistrar, normaliseDonDominioStatus } from './dondominio';
import { registrarApiLive, registrarProxyFromEnv } from './form-transport';
import type { RegistrarContact } from './types';

// Respuestas copiadas de los ejemplos de https://dondominio.dev/es/api/docs/api/ (v1.0.27).

type Call = { url: string; headers: Record<string, string>; body: URLSearchParams };

function fakeApi(handler: (action: string, body: URLSearchParams) => unknown) {
  const calls: Call[] = [];
  const fetchImpl: typeof fetch = async (input, init) => {
    const url = String(input);
    const body = new URLSearchParams(String(init?.body ?? ''));
    calls.push({ url, headers: init?.headers as Record<string, string>, body });
    const target = (init?.headers as Record<string, string>)['x-target-url'] ?? url;
    const action = new URL(target).pathname.replace(/^\/|\/$/g, '');
    const payload = handler(action, body);
    return new Response(JSON.stringify(payload), { status: 200, headers: { 'content-type': 'application/json' } });
  };
  return { calls, fetchImpl };
}

const ok = (action: string, responseData: unknown) => ({ success: true, errorCode: 0, errorCodeMsg: '', action, version: '1.0.27', responseData });
const fail = (action: string, errorCode: number) => ({ success: false, errorCode, errorCodeMsg: 'error', action, version: '1.0.27', responseData: [] });

beforeEach(() => clearDonDominioCheckCache());

const CONFIG = { apiUrl: 'https://simple-api.dondominio.net', user: 'u-test', password: 'p-test' };

const OWNER: RegistrarContact = {
  type: 'organization', firstName: 'Ana', lastName: 'Prueba', organization: 'Prueba S.L.', identNumber: 'B00000000',
  email: 'ana@example.test', phone: '+34.600000000', address: 'Calle Falsa 1', city: 'Oviedo', state: 'Asturias', postcode: '33001', country: 'es',
};

describe('DonDominio: transporte', () => {
  it('manda credenciales y formato en cada llamada, al endpoint de la acción', async () => {
    const { calls, fetchImpl } = fakeApi(a => ok(a, { domains: [{ name: 'libre-demo.com', punycode: 'libre-demo.com', tld: 'com', available: true, premium: false, price: 9.95, currency: 'EUR' }] }));
    const dd = new DonDominioRegistrar({ ...CONFIG, fetchImpl }, { writeEnabled: false });
    const [r] = await dd.checkAvailability(['Libre-Demo.com']);
    expect(r).toEqual({ domain: 'libre-demo.com', available: true, premium: false, costCents: 995, reason: null });
    expect(calls[0]!.url).toBe('https://simple-api.dondominio.net/domain/check/');
    expect(calls[0]!.body.get('apiuser')).toBe('u-test');
    expect(calls[0]!.body.get('apipasswd')).toBe('p-test');
    expect(calls[0]!.body.get('domain')).toBe('libre-demo.com');
  });

  it('con reenviador: destino en X-Target-Url y token en cabecera y cuerpo', async () => {
    const { calls, fetchImpl } = fakeApi(a => ok(a, { name: 'x.es', status: 'active', tsExpir: '2027-01-01' }));
    const dd = new DonDominioRegistrar({ ...CONFIG, fetchImpl, proxy: { url: 'https://proxy.example.test/forward', token: 't'.repeat(20) } }, { writeEnabled: false });
    await dd.hasDomain('x.es');
    expect(calls[0]!.url).toBe('https://proxy.example.test/forward');
    expect(calls[0]!.headers['x-target-url']).toBe('https://simple-api.dondominio.net/domain/getinfo/');
    expect(calls[0]!.headers['x-ola-token']).toBe('t'.repeat(20));
    expect(calls[0]!.body.get('ola_proxy_token')).toBe('t'.repeat(20));
  });

  it('errorCode → tipo de error, sin datos del cliente en el mensaje', async () => {
    expect(classifyDonDominioError(2008)).toBe('not_found');
    expect(classifyDonDominioError(1010)).toBe('client_error');
    expect(classifyDonDominioError(2003)).toBe('server_error');
    expect(classifyDonDominioError(2201)).toBe('api_error');
    const { fetchImpl } = fakeApi(a => fail(a, 2008));
    const dd = new DonDominioRegistrar({ ...CONFIG, fetchImpl }, { writeEnabled: true });
    expect(await dd.hasDomain('no-esta.es')).toBe(false);
    const err = await dd.getAuthCode('no-esta.es').catch(e => e);
    expect(isProviderError(err) && err.kind).toBe('not_found');
    expect(String(err.message)).not.toContain('no-esta.es');
  });

  it('respuesta sin forma esperada → invalid_response; HTTP 5xx → server_error', async () => {
    const dd1 = new DonDominioRegistrar({ ...CONFIG, fetchImpl: async () => new Response('<html>', { status: 200 }) }, { writeEnabled: false });
    expect(await kindOf(dd1.getNameservers('a.es'))).toBe('invalid_response');
    const dd2 = new DonDominioRegistrar({ ...CONFIG, fetchImpl: async () => new Response('', { status: 503 }) }, { writeEnabled: false });
    expect(await kindOf(dd2.getNameservers('a.es'))).toBe('server_error');
  });
});

describe('DonDominio: lectura', () => {
  const { fetchImpl } = fakeApi((action, body) => {
    if (action === 'domain/getinfo' && body.get('infoType') === 'status') {
      return ok(action, { name: 'example-domain.tv', status: 'active', tld: 'tv', tsExpir: '2015-05-14', domainID: 340598, tsCreate: '2005-05-14', renewable: true, renewalMode: 'autorenew', modifyBlock: false, transferBlock: true, whoisPrivacy: true, authcodeCheck: true, serviceAssociated: false, ownerverification: 'verified' });
    }
    if (action === 'domain/getinfo' && body.get('infoType') === 'contact') {
      const c = { contactID: 'JXD-2355464', contactType: 'organization', firstName: 'John', lastName: 'Ballack', orgName: 'Gotham S.L', identNumber: 'B336789224', email: 'john@test.com', phone: '+34.90234232', address: 'Calle García, 25', postalCode: '87500', city: 'Gotham City', state: 'Madrid', country: 'ES', verificationstatus: 'verified', daaccepted: true };
      return ok(action, { name: 'example-domain.tv', status: 'active', contactOwner: c, contactAdmin: c, contactTech: c, contactBilling: c });
    }
    if (action === 'domain/getnameservers') return ok(action, { name: 'example-domain.tv', status: 'active', defaultNS: false, nameservers: [{ order: 2, name: 'NS2.example.com', ipv4: '13.19.246.5' }, { order: 1, name: 'ns1.example.com', ipv4: '13.19.246.4' }] });
    if (action === 'domain/getdnssec') return ok(action, { dnssec: { active: true, entries: [{ keytag: 257, algorithm: 13, digesttype: 2, digest: 'ABCDEF0123' }] } });
    if (action === 'domain/getauthcode') return ok(action, { name: 'example-domain.tv', status: 'active', authcode: "9523as&'asd1wAd" });
    if (action === 'domain/getgluerecords') return ok(action, { name: 'example-domain.tv', gluerecords: [{ name: 'ns1.example-domain.tv', ipv4: '212.20.40.200', ipv6: '2e02:2670:3::1' }] });
    if (action === 'domain/checkfortransfer') return ok(action, { domains: [{ name: 'example01.com', punycode: 'example01.com', tld: 'com', transferavail: true, transfermsg: [], price: 9.95, currency: 'EUR' }] });
    return fail(action, 102);
  });
  const dd = new DonDominioRegistrar({ ...CONFIG, fetchImpl }, { writeEnabled: false });

  it('getInfo combina estado, servidores DNS (en orden) y DNSSEC', async () => {
    expect(await dd.getInfo('Example-Domain.tv')).toEqual({
      domain: 'example-domain.tv', status: 'active', expiresAt: '2015-05-14', locked: true, privacy: true, autoRenewAtRegistrar: true,
      nameservers: ['ns1.example.com', 'ns2.example.com'], dnssec: true,
    });
  });

  it('contactos, authcode, glue, DS y transferencia', async () => {
    const contacts = await dd.getContacts('example-domain.tv');
    expect(contacts.owner).toMatchObject({ type: 'organization', organization: 'Gotham S.L', identNumber: 'B336789224', postcode: '87500', country: 'ES' });
    expect(Object.keys(contacts).sort()).toEqual(['admin', 'billing', 'owner', 'tech']);
    expect(await dd.getAuthCode('example-domain.tv')).toBe("9523as&'asd1wAd");
    expect(await dd.listGlueRecords('example-domain.tv')).toEqual([{ host: 'ns1.example-domain.tv', ips: ['212.20.40.200', '2e02:2670:3::1'] }]);
    expect(await dd.listDsRecords('example-domain.tv')).toEqual([{ keyTag: 257, algorithm: 13, digestType: 2, digest: 'ABCDEF0123' }]);
    expect(await dd.checkTransfer('example01.com')).toEqual({ domain: 'example01.com', transferable: true, reason: null, costCents: 995 });
  });

  it('estados de DonDominio → estados del panel', () => {
    expect(normaliseDonDominioStatus('expired-renewgrace')).toBe('expired');
    expect(normaliseDonDominioStatus('expired-redemption')).toBe('redemption');
    expect(normaliseDonDominioStatus('transfer-pending')).toBe('pending-transfer');
    expect(normaliseDonDominioStatus('register-init')).toBe('pending');
    expect(normaliseDonDominioStatus('renewed')).toBe('active');
  });
});

describe('DonDominio: escrituras', () => {
  it('apagadas: no se envía nada', async () => {
    const { calls, fetchImpl } = fakeApi(a => ok(a, {}));
    const dd = new DonDominioRegistrar({ ...CONFIG, fetchImpl }, { writeEnabled: false });
    for (const op of [() => dd.setNameservers('a.es', ['ns1.x.com', 'ns2.x.com']), () => dd.setLock('a.es', false), () => dd.setPrivacy('a.es', true), () => dd.renew('a.es', 1), () => dd.register({ domain: 'a.es', years: 1, owner: OWNER, nameservers: [] })]) {
      const e = await kindOf(op());
      expect(e).toBe('writes_disabled');
    }
    expect(calls).toHaveLength(0);
  });

  it('encendidas: parámetros según la documentación', async () => {
    const { calls, fetchImpl } = fakeApi((action, body) => {
      if (action === 'domain/getinfo') return ok(action, { name: 'a.es', status: 'active', tsExpir: '2027-03-01' });
      if (action === 'domain/renew') return ok(action, { billing: { total: 6.5, currency: 'EUR' }, domains: [{ name: 'a.es', status: 'renewed', tld: 'es', domainID: 1, tsExpir: '2028-03-01', renewPeriod: body.get('period') }] });
      if (action === 'domain/create') return ok(action, { billing: { total: 12.04, currency: 'EUR' }, domains: [{ name: 'a.es', status: 'register-init', tld: 'es', tsExpir: '', domainID: 45762358, period: 1 }] });
      return ok(action, { name: 'a.es', status: 'active' });
    });
    const dd = new DonDominioRegistrar({ ...CONFIG, fetchImpl }, { writeEnabled: true });
    await dd.setNameservers('a.es', ['ns1.cloudinhosting.com', 'ns2.cloudinhosting.com']);
    await dd.setLock('a.es', false);
    expect(await dd.renew('a.es', 1)).toEqual({ expiresAt: '2028-03-01' });
    await dd.register({ domain: 'a.es', years: 2, owner: OWNER, nameservers: ['ns1.cloudinhosting.com', 'ns2.cloudinhosting.com'] });
    const byAction = (a: string) => calls.filter(c => c.url.endsWith(`/${a}/`)).map(c => c.body);
    expect(byAction('domain/updatenameservers')[0]!.get('nameservers')).toBe('ns1.cloudinhosting.com,ns2.cloudinhosting.com');
    const lock = byAction('domain/update')[0]!;
    expect([lock.get('updateType'), lock.get('transferBlock')]).toEqual(['transferBlock', 'false']);
    expect(byAction('domain/renew')[0]!.get('curExpDate')).toBe('2027-03-01');
    const create = byAction('domain/create')[0]!;
    expect([create.get('period'), create.get('ownerContactType'), create.get('ownerContactOrgName'), create.get('ownerContactCountry'), create.get('ownerContactPostalCode')]).toEqual(['2', 'organization', 'Prueba S.L.', 'ES', '33001']);
  });

  it('campos de contacto con prefijo del rol; particulares sin OrgName', () => {
    const f = contactFields('admin', { ...OWNER, type: 'individual', organization: null });
    expect(f.adminContactType).toBe('individual');
    expect(f.adminContactOrgName).toBeUndefined();
    expect(f.adminContactPhone).toBe('+34.600000000');
  });
});

describe('DonDominio: configuración', () => {
  it('sin REGISTRAR_API_LIVE no se crea el cliente real aunque haya credenciales', async () => {
    const p = createDonDominioRegistrar({ configured: true, writeEnabled: false });
    const e = await kindOf(p.getInfo('a.es'));
    expect(e).toBe('not_configured');
    expect(p.capabilities).toContain('register');
    expect(registrarApiLive({})).toBe(false);
    expect(registrarApiLive({ REGISTRAR_API_LIVE: 'true' })).toBe(true);
  });

  it('reenviador de registradores: solo con URL y token válidos', () => {
    expect(registrarProxyFromEnv({})).toBeUndefined();
    expect(registrarProxyFromEnv({ REGISTRAR_PROXY_URL: 'https://p.example.test/f', REGISTRAR_PROXY_TOKEN: 'corto' })).toBeUndefined();
    expect(registrarProxyFromEnv({ REGISTRAR_PROXY_URL: 'https://p.example.test/f', REGISTRAR_PROXY_TOKEN: 'x'.repeat(16) })).toEqual({ url: 'https://p.example.test/f', token: 'x'.repeat(16) });
  });
});

describe('DonDominio: disponibilidad dentro de su política de uso', () => {
  const checkOk = (domain: string, available = true) =>
    ok('domain/check', { domains: [{ name: domain, punycode: domain, tld: domain.split('.').pop(), available, premium: false, price: 9.95, currency: 'EUR' }] });

  it('nunca más de 2 consultas a la vez (DonDominio admite 3 por IP) y en el orden pedido', async () => {
    let active = 0;
    let peak = 0;
    const fetchImpl: typeof fetch = async (_input, init) => {
      active++;
      peak = Math.max(peak, active);
      await new Promise(r => setTimeout(r, 5));
      active--;
      const domain = new URLSearchParams(String(init?.body ?? '')).get('domain')!;
      return new Response(JSON.stringify(checkOk(domain, !domain.startsWith('ocupado'))), { status: 200 });
    };
    const dd = new DonDominioRegistrar({ ...CONFIG, fetchImpl }, { writeEnabled: false });
    const names = ['a.es', 'b.com', 'ocupado.net', 'c.org', 'd.eu', 'e.pro'];
    const r = await dd.checkAvailability(names);
    expect(peak).toBe(2);
    expect(r.map(x => x.domain)).toEqual(names);
    expect(r.find(x => x.domain === 'ocupado.net')!.available).toBe(false);
  });

  it('guarda las respuestas: repetir la búsqueda no vuelve a llamar', async () => {
    let calls = 0;
    const fetchImpl: typeof fetch = async (_input, init) => {
      calls++;
      const domain = new URLSearchParams(String(init?.body ?? '')).get('domain')!;
      return new Response(JSON.stringify(checkOk(domain)), { status: 200 });
    };
    const dd = new DonDominioRegistrar({ ...CONFIG, fetchImpl }, { writeEnabled: false });
    await dd.checkAvailability(['uno.es', 'dos.com']);
    await dd.checkAvailability(['uno.es', 'dos.com', 'tres.net']);
    expect(calls).toBe(3);
  });

  it('si nos frenan (429) reintenta una vez; si sigue, ese dominio se omite y el resto se devuelve', async () => {
    vi.useFakeTimers();
    try {
      const attempts: Record<string, number> = {};
      const fetchImpl: typeof fetch = async (_input, init) => {
        const domain = new URLSearchParams(String(init?.body ?? '')).get('domain')!;
        attempts[domain] = (attempts[domain] ?? 0) + 1;
        if (domain === 'siempre-429.com' || (domain === 'una-vez-429.es' && attempts[domain] === 1)) return new Response('Too Many Requests', { status: 429 });
        return new Response(JSON.stringify(checkOk(domain)), { status: 200 });
      };
      const dd = new DonDominioRegistrar({ ...CONFIG, fetchImpl }, { writeEnabled: false });
      const pending = dd.checkAvailability(['una-vez-429.es', 'siempre-429.com', 'bien.net']);
      await vi.runAllTimersAsync();
      const r = await pending;
      expect(r.map(x => x.domain)).toEqual(['una-vez-429.es', 'bien.net']);
      expect(attempts).toEqual({ 'una-vez-429.es': 2, 'siempre-429.com': 2, 'bien.net': 1 });
    } finally {
      vi.useRealTimers();
    }
  });

  it('si fallan todas, lanza el error (la búsqueda usa el respaldo)', async () => {
    vi.useFakeTimers();
    try {
      const fetchImpl: typeof fetch = async () => new Response('Too Many Requests', { status: 429 });
      const dd = new DonDominioRegistrar({ ...CONFIG, fetchImpl }, { writeEnabled: false });
      const pending = dd.checkAvailability(['x.es', 'y.com']).then(() => null, (e: unknown) => e);
      await vi.runAllTimersAsync();
      const error = await pending;
      expect(isProviderError(error) && error.httpStatus).toBe(429);
    } finally {
      vi.useRealTimers();
    }
  });
});
