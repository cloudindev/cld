import { describe, expect, it } from 'vitest';
import { HttpBilling } from '../providers/billing/http';
import { isProviderError } from '../providers/errors';

// El cliente real de WHMCS en las acciones de tickets, contra respuestas con la forma de la documentación
// (developers.whmcs.com: GetTickets, GetTicket, OpenTicket, AddTicketReply, UpdateTicket,
// GetTicketAttachment, GetSupportDepartments). Valores ficticios.

type Call = { body: URLSearchParams };

function fakeFetch(responder: (action: string, body: URLSearchParams) => unknown, calls: Call[] = []): typeof fetch {
  return (async (_url: string | URL | Request, init?: RequestInit) => {
    const body = new URLSearchParams(String(init?.body ?? ''));
    calls.push({ body });
    return new Response(JSON.stringify(responder(body.get('action') ?? '', body)), { status: 200, headers: { 'content-type': 'application/json' } });
  }) as typeof fetch;
}

const base = { apiUrl: 'https://panel.example/includes/api.php', identifier: 'ID', secret: 'SECRET', sleepImpl: async () => {} };

const getTicketResponse = {
  result: 'success', ticketid: '41', tid: '516757', c: 'CODIGO-ACCESO', deptid: '1', deptname: 'Soporte técnico', userid: '9001', contactid: '0',
  name: '', email: '', cc: '', date: '2026-12-01 10:00:00', subject: 'Error &quot;500&quot;', status: 'Answered', priority: 'Medium', admin: '',
  lastreply: '2026-12-02 11:00:00', flag: '0', service: 'S5101',
  replies: { reply: [
    { replyid: '0', userid: '9001', contactid: '0', name: '', email: '', requestor_name: 'Cliente Demo', requestor_type: 'Owner', date: '2026-12-01 10:00:00', message: 'La web da error', attachment: '123_captura.png', attachments: [{ filename: 'captura.png', index: 0 }], attachments_removed: false, admin: '' },
    { replyid: '77', userid: '0', contactid: '0', name: 'Demo Admin', email: '', requestor_name: 'Demo Admin', requestor_type: 'Operator', date: '2026-12-02 11:00:00', message: 'Corregido', attachment: '', attachments: [], attachments_removed: false, admin: 'Demo Admin' },
  ] },
  notes: { note: [{ noteid: '1', admin: 'Demo Admin', message: 'Nota interna que el cliente no debe ver' }] },
};

describe('WHMCS · tickets', () => {
  it('GetTicket: primer mensaje del ticket (replyid 0), autor del personal, servicio asociado y sin notas internas', async () => {
    const b = new HttpBilling({ ...base, writeEnabled: false, fetchImpl: fakeFetch(() => getTicketResponse) });
    const t = await b.getTicket(41);
    expect(t).toMatchObject({ ticketId: 41, tid: '516757', clientId: 9001, subject: 'Error "500"', related: { kind: 'service', id: 5101 } });
    expect(t!.messages.map(m => [m.replyId, m.author, m.attachments.length])).toEqual([[0, 'client', 1], [77, 'staff', 0]]);
    expect(JSON.stringify(t)).not.toContain('Nota interna');
    expect(JSON.stringify(t)).not.toContain('CODIGO-ACCESO');
  });

  it('GetTickets: pide por cliente y descarta lo que no sea suyo', async () => {
    const calls: Call[] = [];
    const b = new HttpBilling({
      ...base,
      writeEnabled: false,
      fetchImpl: fakeFetch(() => ({ result: 'success', totalresults: '2', tickets: { ticket: [
        { id: '41', tid: '516757', deptid: '1', userid: '9001', subject: 'Uno', status: 'Open', priority: 'Low', date: '2026-12-01 10:00:00', lastreply: '', service: '' },
        { id: '42', tid: '516758', deptid: '1', userid: '1234', subject: 'Ajeno', status: 'Open', priority: 'Low', date: '2026-12-01 10:00:00', lastreply: '', service: '' },
      ] } }), calls),
    });
    const r = await b.listTickets(9001, { limit: 100, offset: 100 });
    expect(r.tickets.map(t => t.ticketId)).toEqual([41]);
    expect(calls[0]!.body.get('clientid')).toBe('9001');
    expect(calls[0]!.body.get('limitstart')).toBe('100');
    expect(calls[0]!.body.get('limitnum')).toBe('100');
  });

  it('OpenTicket: departamento, servicio o dominio y adjuntos en base64 de un JSON [{name, data}]', async () => {
    const calls: Call[] = [];
    const b = new HttpBilling({ ...base, writeEnabled: true, fetchImpl: fakeFetch(() => ({ result: 'success', id: '90', tid: '777111', c: 'x' }), calls) });
    const r = await b.openTicket({ clientId: 9001, departmentId: 2, subject: 'Hola', message: 'Mensaje', priority: 'High', related: { kind: 'domain', id: 8101 }, attachments: [{ name: 'a.txt', dataBase64: Buffer.from('hola').toString('base64') }] });
    expect(r).toEqual({ ticketId: 90, tid: '777111' });
    const body = calls[0]!.body;
    expect(body.get('action')).toBe('OpenTicket');
    expect(body.get('clientid')).toBe('9001');
    expect(body.get('deptid')).toBe('2');
    expect(body.get('domainid')).toBe('8101');
    expect(body.get('serviceid')).toBeNull();
    const files = JSON.parse(Buffer.from(body.get('attachments')!, 'base64').toString('utf8')) as { name: string; data: string }[];
    expect(files).toEqual([{ name: 'a.txt', data: Buffer.from('hola').toString('base64') }]);
  });

  it('AddTicketReply, UpdateTicket y GetTicketAttachment', async () => {
    const calls: Call[] = [];
    const b = new HttpBilling({
      ...base,
      writeEnabled: true,
      fetchImpl: fakeFetch(action => (action === 'GetTicketAttachment' ? { result: 'success', filename: 'captura.png', data: 'iVBORw0K' } : { result: 'success', ticketid: '41' }), calls),
    });
    await b.replyTicket({ ticketId: 41, clientId: 9001, message: 'Gracias' });
    await b.closeTicket(41);
    expect(await b.getTicketAttachment({ ticketId: 41, replyId: 0, type: 'ticket', index: 0 })).toEqual({ filename: 'captura.png', dataBase64: 'iVBORw0K' });
    await b.getTicketAttachment({ ticketId: 41, replyId: 77, type: 'reply', index: 1 });
    expect(calls.map(c => c.body.get('action'))).toEqual(['AddTicketReply', 'UpdateTicket', 'GetTicketAttachment', 'GetTicketAttachment']);
    expect(calls[0]!.body.get('clientid')).toBe('9001');
    expect(calls[1]!.body.get('status')).toBe('Closed');
    expect([calls[2]!.body.get('type'), calls[2]!.body.get('relatedid')]).toEqual(['ticket', '41']);
    expect([calls[3]!.body.get('type'), calls[3]!.body.get('relatedid'), calls[3]!.body.get('index')]).toEqual(['reply', '77', '1']);
  });

  it('con WHMCS_WRITE_ENABLED apagado no se llama a WHMCS', async () => {
    const calls: Call[] = [];
    const b = new HttpBilling({ ...base, writeEnabled: false, fetchImpl: fakeFetch(() => ({ result: 'success' }), calls) });
    for (const attempt of [
      () => b.openTicket({ clientId: 9001, departmentId: 1, subject: 'x', message: 'y', priority: 'Low' }),
      () => b.replyTicket({ ticketId: 41, clientId: 9001, message: 'y' }),
      () => b.closeTicket(41),
    ]) {
      const error = await attempt().catch((e: unknown) => e);
      expect(isProviderError(error) && error.kind).toBe('writes_disabled');
    }
    expect(calls).toHaveLength(0);
  });

  it('sin permiso (HTTP 403 de WHMCS) es «todavía no disponible», no una avería', async () => {
    const b = new HttpBilling({
      ...base,
      writeEnabled: false,
      fetchImpl: (async () => new Response(JSON.stringify({ result: 'error', message: 'Invalid Permissions: API action "gettickets" is not allowed' }), { status: 403 })) as typeof fetch,
    });
    const error = await b.listTickets(9001).catch((e: unknown) => e);
    expect(isProviderError(error) && error.kind).toBe('permission_denied');
  });
});

describe('soporte · errores de otra copia del módulo', () => {
  it('reconoce un ProviderError por su forma (capas distintas de Next) y da el texto para el cliente', async () => {
    const { providerErrorOf, supportCustomerMessage } = await import('./errors');
    class ForeignProviderError extends Error {
      provider = 'whmcs';
      action = 'AddTicketReply';
      kind = 'writes_disabled';
      constructor() {
        super('whmcs: escrituras desactivadas');
        this.name = 'ProviderError';
      }
    }
    const foreign = new ForeignProviderError();
    expect(providerErrorOf(foreign)?.kind).toBe('writes_disabled');
    expect(supportCustomerMessage(foreign)).toContain('todavía no está disponible');
    expect(supportCustomerMessage(foreign)).not.toContain('escrituras desactivadas');
    expect(providerErrorOf(new Error('x'))).toBeNull();
    expect(providerErrorOf(Object.assign(new Error('x'), { name: 'ProviderError' }))).toBeNull();
  });
});
