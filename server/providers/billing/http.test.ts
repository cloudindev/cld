import { describe, expect, it } from 'vitest';
import { bankCodeFromIban, HttpBilling, centsToDecimal, classifyApiError, parseRelated, PROXY_TOKEN_FIELD } from './http';
import { parseFormattedMoney, stripSecrets } from './schemas';

type Call = { url: string; headers: Record<string, string>; body: URLSearchParams };

function fakeFetch(responder: (action: string, body: URLSearchParams) => unknown, calls: Call[] = []): typeof fetch {
  return (async (url: string | URL | Request, init?: RequestInit) => {
    const body = new URLSearchParams(String(init?.body ?? ''));
    calls.push({ url: String(url), headers: (init?.headers ?? {}) as Record<string, string>, body });
    const payload = responder(body.get('action') ?? '', body);
    return new Response(JSON.stringify(payload), { status: 200, headers: { 'content-type': 'application/json' } });
  }) as typeof fetch;
}

const base = { apiUrl: 'https://panel.example/includes/api.php', identifier: 'ID', secret: 'SECRET', writeEnabled: false, sleepImpl: async () => {} };

// Forma real de GetClientsProducts (claves comprobadas el 2026-12-19), con valores ficticios.
const productsResponse = {
  result: 'success', totalresults: 1, startnumber: 0, numreturned: 1,
  products: { product: [{
    id: 5101, qty: 1, clientid: 9001, orderid: 1, ordernumber: '1', pid: 2, regdate: '2025-01-01', name: 'Premium', translated_name: 'Premium',
    groupname: 'Hosting Web', translated_groupname: 'Hosting Web', domain: 'ejemplo-demo.es', dedicatedip: '', serverid: 3, servername: 'Plesk 03',
    serverip: '192.0.2.13', serverhostname: 's3.example', suspensionreason: '', firstpaymentamount: '89.50', recurringamount: '89.50',
    paymentmethod: 'stripe', paymentmethodname: 'Tarjeta', billingcycle: 'Annually', nextduedate: '2027-01-01', status: 'Active',
    username: 'demo', password: 'CONTRASEÑA-EN-CLARO', subscriptionid: '', promoid: 0, overideautosuspend: 0, overidesuspenduntil: '0000-00-00',
    ns1: '', ns2: '', assignedips: '', notes: '', diskusage: 100, disklimit: 2000, bwusage: 10, bwlimit: 0, lastupdate: '0000-00-00 00:00:00',
    customfields: { customfield: [{ id: 1, name: 'Contraseña root', translated_name: 'Contraseña root', value: 'ROOT-EN-CLARO' }, { id: 2, name: 'Sistema operativo', translated_name: 'Sistema operativo', value: 'Debian 12' }] }, configoptions: { configoption: [{ id: 1, option: 'Disco', type: 'dropdown', value: '20 GB' }] },
  }] },
};

describe('HttpBilling', () => {
  it('quita la contraseña de los servicios y no la deja en ningún sitio', async () => {
    const b = new HttpBilling({ ...base, fetchImpl: fakeFetch(() => productsResponse) });
    const services = await b.listServices(9001);
    expect(services).toHaveLength(1);
    expect(JSON.stringify(services)).not.toContain('CONTRASEÑA-EN-CLARO');
    expect(services[0]).not.toHaveProperty('password');
    expect(services[0]!.recurringCents).toBe(8950);
    expect(services[0]!.configOptions).toEqual([{ option: 'Disco', value: '20 GB' }]);
    // Campos personalizados con nombre de secreto: fuera en el adaptador.
    expect(JSON.stringify(services)).not.toContain('ROOT-EN-CLARO');
    expect(services[0]!.customFields).toEqual([{ name: 'Sistema operativo', value: 'Debian 12' }]);
    expect(services[0]!.usage.updatedAt).toBeNull();
  });

  it('nunca devuelve un servicio de otro cliente aunque WHMCS lo mande', async () => {
    const other = structuredClone(productsResponse);
    other.products.product[0]!.clientid = 1234;
    const b = new HttpBilling({ ...base, fetchImpl: fakeFetch(() => other) });
    expect(await b.listServices(9001)).toEqual([]);
  });

  it('por el reenviador: URL del proxy, destino en X-Target-Url y token en cabecera y cuerpo', async () => {
    const calls: Call[] = [];
    const b = new HttpBilling({ ...base, proxyUrl: 'https://proxy.example/forward', proxyToken: 'T'.repeat(40), fetchImpl: fakeFetch(() => ({ result: 'success', invoices: '' }), calls) });
    await b.listInvoices(9001);
    expect(calls[0]!.url).toBe('https://proxy.example/forward');
    expect(calls[0]!.headers['x-target-url']).toBe(base.apiUrl);
    expect(calls[0]!.headers['x-ola-token']).toBe('T'.repeat(40));
    expect(calls[0]!.body.get(PROXY_TOKEN_FIELD)).toBe('T'.repeat(40));
    expect(calls[0]!.body.get('action')).toBe('GetInvoices');
  });

  it('sin proxy llama directo y no manda el token', async () => {
    const calls: Call[] = [];
    const b = new HttpBilling({ ...base, fetchImpl: fakeFetch(() => ({ result: 'success', invoices: '' }), calls) });
    await b.listInvoices(9001);
    expect(calls[0]!.url).toBe(base.apiUrl);
    expect(calls[0]!.body.has(PROXY_TOKEN_FIELD)).toBe(false);
  });

  it('con escrituras apagadas no llama a WHMCS', async () => {
    const calls: Call[] = [];
    const b = new HttpBilling({ ...base, fetchImpl: fakeFetch(() => ({ result: 'success' }), calls) });
    await expect(b.addOrder({ clientId: 1, paymentMethod: 'stripe' })).rejects.toMatchObject({ kind: 'writes_disabled' });
    await expect(b.openTicket({ clientId: 1, departmentId: 1, subject: 'a', message: 'b', priority: 'Low' })).rejects.toMatchObject({ kind: 'writes_disabled' });
    await expect(b.updateDomainNameservers(1, ['ns1.example'])).rejects.toMatchObject({ kind: 'writes_disabled' });
    await expect(b.createSsoToken({ clientId: 1, destination: 'clientarea:invoices' })).rejects.toMatchObject({ kind: 'writes_disabled' });
    expect(calls).toHaveLength(0);
  });

  it('ValidateLogin incorrecto → null; sin permiso → error de permisos', async () => {
    const bad = new HttpBilling({ ...base, fetchImpl: fakeFetch(() => ({ result: 'error', message: 'Email or Password Invalid' })) });
    expect(await bad.validateLogin('a@b.test', 'x')).toBeNull();
    const denied = new HttpBilling({ ...base, fetchImpl: fakeFetch(() => ({ result: 'error', message: 'Invalid Permissions: API action "validatelogin" is not allowed' })) });
    await expect(denied.validateLogin('a@b.test', 'x')).rejects.toMatchObject({ kind: 'permission_denied' });
  });

  it('403 con sobre JSON de permisos → permission_denied', async () => {
    const f = (async () => new Response(JSON.stringify({ result: 'error', message: 'Invalid Permissions: API action "gettickets" is not allowed' }), { status: 403 })) as typeof fetch;
    const b = new HttpBilling({ ...base, fetchImpl: f });
    await expect(b.listTickets(1)).rejects.toMatchObject({ kind: 'permission_denied', httpStatus: 403 });
  });

  it('ValidateLogin bueno: descarta el hash de la contraseña', async () => {
    const b = new HttpBilling({ ...base, fetchImpl: fakeFetch(() => ({ result: 'success', userid: '7001', passwordhash: '$2y$10$hash', twoFactorEnabled: false })) });
    const r = await b.validateLogin('a@b.test', 'x');
    expect(r).toEqual({ userId: 7001, twoFactorEnabled: false });
  });

  it('desenvuelve las listas de WHMCS (una fila = objeto, vacía = "")', async () => {
    const one = new HttpBilling({ ...base, fetchImpl: fakeFetch(() => ({ result: 'success', totalresults: 1, invoices: { invoice: { id: 3, userid: 9001, status: 'Unpaid', total: '12.10', invoicenum: '' } } })) });
    const r = await one.listInvoices(9001);
    expect(r.invoices).toHaveLength(1);
    expect(r.invoices[0]!.balanceCents).toBe(1210);
    expect(r.invoices[0]!.invoiceNumber).toBeNull();
  });

  it('reintenta las lecturas ante un 5xx', async () => {
    let n = 0;
    const f = (async () => {
      n += 1;
      return n === 1 ? new Response('caído', { status: 502 }) : new Response(JSON.stringify({ result: 'success', domains: '' }), { status: 200 });
    }) as typeof fetch;
    const b = new HttpBilling({ ...base, fetchImpl: f });
    expect(await b.listDomains(9001)).toEqual([]);
    expect(n).toBe(2);
  });

  it('GetInvoice de una factura que no existe → null', async () => {
    const b = new HttpBilling({ ...base, fetchImpl: fakeFetch(() => ({ result: 'error', message: 'Invoice ID Not Found' })) });
    expect(await b.getInvoice(999)).toBeNull();
  });
});

describe('utilidades de WHMCS', () => {
  it('importes', () => {
    expect(centsToDecimal(1210)).toBe('12.10');
    expect(centsToDecimal(-5)).toBe('-0.05');
    expect(parseFormattedMoney('1.234,56€')).toBe(123456);
    expect(parseFormattedMoney('€1,234.56 EUR')).toBe(123456);
    expect(parseFormattedMoney('0,00€')).toBe(0);
  });
  it('clasifica errores', () => {
    expect(classifyApiError('Invalid Permissions: API action "gettickets" is not allowed')).toBe('permission_denied');
    expect(classifyApiError('Registrar Function Not Supported')).toBe('unsupported');
    expect(classifyApiError('Ticket ID Not Found')).toBe('not_found');
    expect(classifyApiError('Email is required')).toBe('api_error');
  });
  it('servicio asociado de un ticket', () => {
    expect(parseRelated('S123')).toEqual({ kind: 'service', id: 123 });
    expect(parseRelated('D45')).toEqual({ kind: 'domain', id: 45 });
    expect(parseRelated('')).toBeNull();
  });
  it('stripSecrets en profundidad', () => {
    expect(stripSecrets({ a: 1, password: 'x', nested: [{ eppcode: 'y', ok: true }] })).toEqual({ a: 1, nested: [{ ok: true }] });
    expect(stripSecrets({ eppcode: 'y' }, ['eppcode'])).toEqual({ eppcode: 'y' });
  });
});

describe('bankCodeFromIban', () => {
  it('saca la entidad del IBAN (WHMCS exige bank_code)', () => {
    expect(bankCodeFromIban('ES91 2100 0418 4502 0005 1332')).toBe('2100');
    expect(bankCodeFromIban('x')).toBe('');
  });
});

describe('HttpBilling · DomainWhois', () => {
  it('un .es «libre» según el whois de WHMCS queda sin dato (no es fiable: dio google.es como libre)', async () => {
    const b = new HttpBilling({ ...base, fetchImpl: fakeFetch(() => ({ result: 'success', status: 'available', whois: '' })) });
    expect((await b.checkDomainAvailability('google.es')).status).toBe('unknown');
    expect((await b.checkDomainAvailability('mi-tienda.com.es')).status).toBe('unknown');
    expect((await b.checkDomainAvailability('libre-de-verdad.com')).status).toBe('available');
  });
  it('un .es ocupado sí se cree', async () => {
    const b = new HttpBilling({ ...base, fetchImpl: fakeFetch(() => ({ result: 'success', status: 'unavailable', whois: '' })) });
    expect((await b.checkDomainAvailability('google.es')).status).toBe('unavailable');
  });
});

describe('HttpBilling · interruptor solo de tickets (WHMCS_TICKETS_WRITE_ENABLED)', () => {
  it('abre, responde y cierra tickets, pero ninguna otra escritura llega a WHMCS', async () => {
    const calls: Call[] = [];
    const b = new HttpBilling({
      ...base,
      writeEnabled: false,
      ticketWritesEnabled: true,
      fetchImpl: fakeFetch(action => (action === 'OpenTicket' ? { result: 'success', id: 77, tid: 'ABC-123', c: 'x' } : { result: 'success' }), calls),
    });
    expect(b.writeEnabled).toBe(false);
    expect(b.ticketWritesEnabled).toBe(true);
    expect(await b.openTicket({ clientId: 1, departmentId: 1, subject: 'Hola', message: 'Prueba', priority: 'Medium' })).toEqual({ ticketId: 77, tid: 'ABC-123' });
    await b.replyTicket({ ticketId: 77, clientId: 1, message: 'Más datos' });
    await b.closeTicket(77);
    await expect(b.updateClient(1, { firstName: 'X' } as never)).rejects.toMatchObject({ kind: 'writes_disabled' });
    expect(calls.map(c => c.body.get('action'))).toEqual(['OpenTicket', 'AddTicketReply', 'UpdateTicket']);
  });

  it('sin el interruptor, los tickets tampoco se escriben', async () => {
    const b = new HttpBilling({ ...base, writeEnabled: false, fetchImpl: fakeFetch(() => ({ result: 'success' })) });
    expect(b.ticketWritesEnabled).toBe(false);
    await expect(b.openTicket({ clientId: 1, departmentId: 1, subject: 'Hola', message: 'Prueba', priority: 'Medium' })).rejects.toMatchObject({ kind: 'writes_disabled' });
  });
});
