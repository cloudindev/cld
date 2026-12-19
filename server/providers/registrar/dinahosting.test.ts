import { describe, expect, it } from 'vitest';
import { kindOf } from '../../dominios/test-errors';
import { classifyDinahostingError, structFields } from './dinahosting-api';
import { contactFromDinahosting, contactToDinahosting, DinahostingRegistrar, privacyFrom } from './dinahosting';

// Respuestas con la forma de la documentación de dinahosting (`responseCode` 1000 = correcto).

function fakeApi(handler: (command: string, body: URLSearchParams) => { responseCode: number; data?: unknown }) {
  const calls: URLSearchParams[] = [];
  const fetchImpl: typeof fetch = async (_input, init) => {
    const body = new URLSearchParams(String(init?.body ?? ''));
    calls.push(body);
    return new Response(JSON.stringify({ trId: 'x', ...handler(body.get('command') ?? '', body), message: 'Success.' }), { status: 200 });
  };
  return { calls, fetchImpl };
}

const CONFIG = { apiUrl: 'https://dinahosting.com/special/api.php', user: 'u-test', password: 'p-test' };

describe('dinahosting', () => {
  it('manda command, responseType y credenciales en el cuerpo', async () => {
    const { calls, fetchImpl } = fakeApi(() => ({ responseCode: 1000, data: '2027-05-01' }));
    const dh = new DinahostingRegistrar({ ...CONFIG, fetchImpl }, { writeEnabled: false });
    expect(await dh.hasDomain('blog-demo.com')).toBe(true);
    expect([calls[0]!.get('command'), calls[0]!.get('responseType'), calls[0]!.get('AUTH_USER'), calls[0]!.get('AUTH_PWD'), calls[0]!.get('domain')]).toEqual(['Domain_GetExpirationDate', 'Json', 'u-test', 'p-test', 'blog-demo.com']);
  });

  it('códigos de error', async () => {
    expect(classifyDinahostingError(2303)).toBe('not_found');
    expect(classifyDinahostingError(2200)).toBe('client_error');
    expect(classifyDinahostingError(2307)).toBe('unsupported');
    expect(classifyDinahostingError(2502)).toBe('server_error');
    const { fetchImpl } = fakeApi(() => ({ responseCode: 2303 }));
    const dh = new DinahostingRegistrar({ ...CONFIG, fetchImpl }, { writeEnabled: false });
    expect(await dh.hasDomain('ajeno.com')).toBe(false);
  });

  it('getInfo: caducidad, bloqueo, privacidad y DNS', async () => {
    const { fetchImpl } = fakeApi(command => {
      if (command === 'Domain_GetExpirationDate') return { responseCode: 1000, data: '2030-01-31' };
      if (command === 'Domain_Status_IsLocked') return { responseCode: 1000, data: true };
      if (command === 'Domain_WhoisPrivacy_Get') return { responseCode: 1000, data: { active: false } };
      if (command === 'Domain_Dnss_Get') return { responseCode: 1000, data: ['NS.dinahosting.com', 'ns2.dinahosting.com'] };
      return { responseCode: 2000 };
    });
    const dh = new DinahostingRegistrar({ ...CONFIG, fetchImpl }, { writeEnabled: false });
    expect(await dh.getInfo('blog-demo.com')).toEqual({ domain: 'blog-demo.com', status: 'active', expiresAt: '2030-01-31', locked: true, privacy: false, autoRenewAtRegistrar: null, nameservers: ['ns.dinahosting.com', 'ns2.dinahosting.com'], dnssec: null });
  });

  it('escrituras: apagadas no llaman; encendidas usan los comandos documentados', async () => {
    const { calls, fetchImpl } = fakeApi(command => (command === 'Domain_Contacts_GetAll' ? { responseCode: 1000, data: { OwnerFirstName: 'Ana', OwnerLastName: 'P', OwnerEmailAddress: 'a@example.test', OwnerCountry: 'ES' } } : { responseCode: 1000, data: null }));
    const off = new DinahostingRegistrar({ ...CONFIG, fetchImpl }, { writeEnabled: false });
    expect(await kindOf(off.setLock('a.com', false))).toBe('writes_disabled');
    expect(calls).toHaveLength(0);
    const on = new DinahostingRegistrar({ ...CONFIG, fetchImpl }, { writeEnabled: true });
    await on.setLock('a.com', false);
    await on.setNameservers('a.com', ['ns1.cloudinhosting.com', 'ns2.cloudinhosting.com']);
    await on.updateContacts('a.com', { tech: { type: 'individual', firstName: 'Tec', lastName: 'Nico', organization: null, identNumber: null, email: 't@example.test', phone: '+34.600000000', address: 'C/ 1', city: 'X', state: 'Y', postcode: '33001', country: 'es' } });
    expect(calls.map(c => c.get('command'))).toEqual(['Domain_Status_Unlock', 'Domain_Dnss_Set', 'Domain_Contacts_GetAll', 'Domain_Contacts_SetAll']);
    expect(calls[1]!.get('dnss')).toBe('ns1.cloudinhosting.com,ns2.cloudinhosting.com');
    const set = calls[3]!;
    expect(set.get('contacts[OwnerFirstName]')).toBe('Ana');
    expect(set.get('contacts[TechCountry]')).toBe('ES');
    expect(await kindOf(on.register())).toBe('unsupported');
  });

  it('contactos y privacidad: conversiones', () => {
    const c = contactFromDinahosting('Admin', { AdminFirstName: 'A', AdminOrganizationName: 'Org', AdminPostalCode: 15705, AdminEmailAddress: 'x@example.test' });
    expect(c).toMatchObject({ type: 'organization', organization: 'Org', postcode: '15705' });
    expect(contactFromDinahosting('Tech', {})).toBeNull();
    expect(contactToDinahosting('Owner', { ...c!, type: 'individual' }).OwnerOrganizationName).toBeNull();
    expect(structFields('contacts', { A: '1', B: null })).toEqual({ 'contacts[A]': '1' });
    expect(privacyFrom(true)).toBe(true);
    expect(privacyFrom({ status: 'inactive' })).toBe(false);
    expect(privacyFrom('raro')).toBeNull();
  });
});
