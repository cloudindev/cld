import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { resetEnvCache } from '../env';
import type { PanelContext } from '../panel/context';
import { billing } from '../providers';
import { attachmentFor, closeTicketFor, openTicketFor, replyToTicket } from './actions';
import { resolvePrefill, ticketsOf } from './data';

// Acciones del área «soporte» con el WHMCS simulado y los guardas de verdad. Lo importante: un cliente
// (9001) no puede leer, responder, cerrar ni descargar nada de un ticket de otro (9002), ni asociar a su
// ticket un servicio o dominio ajeno.

const PNG = Uint8Array.from(Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64'));

function ctxFor(clientId: number): PanelContext {
  return { accountId: `acc-${clientId}`, sessionId: `ses-${clientId}`, clientId, whmcsUserId: null, email: `c${clientId}@cloudin.test`, displayName: null, source: 'mock', totpEnabled: false, reauthAt: null };
}
const me = ctxFor(9001);
const other = ctxFor(9002);

const saved = { ...process.env };
function useMock(writes = true) {
  process.env.USE_MOCK_PROVIDERS = 'true';
  delete process.env.DATABASE_URL;
  if (writes) delete process.env.MOCK_WRITES_DISABLED;
  else process.env.MOCK_WRITES_DISABLED = 'true';
  resetEnvCache();
}

beforeEach(() => {
  // Un simulado nuevo por prueba: la clave del registro cambia si cambian los interruptores.
  useMock(false);
  billing();
  useMock(true);
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
});

afterAll(() => {
  process.env = saved;
  resetEnvCache();
  vi.restoreAllMocks();
});

const valid = { departmentId: '1', subject: 'La web va lenta', message: 'Desde esta mañana la web tarda mucho en cargar.', priority: 'Medium', related: 'service:5101', files: [] };

describe('soporte · abrir', () => {
  it('abre un ticket con servicio propio y un adjunto, y el adjunto se puede descargar', async () => {
    const r = await openTicketFor(me, { ...valid, files: [{ name: 'captura.png', bytes: PNG }] });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const t = await billing().getTicket(r.data.ticketId);
    expect(t).toMatchObject({ clientId: 9001, departmentId: 1, related: { kind: 'service', id: 5101 }, status: 'Open' });
    const first = t!.messages[0]!;
    const file = await attachmentFor(me, r.data.ticketId, first.replyId, 0);
    expect(file.ok && Buffer.from(file.data.bytes).equals(Buffer.from(PNG))).toBe(true);
    // El otro cliente no puede bajarlo.
    expect(await attachmentFor(other, r.data.ticketId, first.replyId, 0)).toMatchObject({ ok: false, reason: 'not_found' });
  });

  it('otro cliente no puede asociar a su ticket un servicio o dominio ajeno', async () => {
    const before = (await billing().listTickets(9001)).total;
    expect(await openTicketFor(me, { ...valid, related: 'service:6101' })).toMatchObject({ ok: false, reason: 'invalid', fieldErrors: { related: expect.any(String) } });
    const foreignDomain = (await billing().listDomains(9002))[0]!.domainId;
    expect(await openTicketFor(me, { ...valid, related: `domain:${foreignDomain}` })).toMatchObject({ ok: false, reason: 'invalid' });
    expect((await billing().listTickets(9001)).total).toBe(before);
    expect((await billing().listTickets(9002)).total).toBe(1);
  });

  it('departamento fuera de la lista, campos vacíos y adjuntos no válidos', async () => {
    expect(await openTicketFor(me, { ...valid, departmentId: '999' })).toMatchObject({ ok: false, fieldErrors: { departmentId: expect.any(String) } });
    expect(await openTicketFor(me, { ...valid, subject: '', message: 'x' })).toMatchObject({ ok: false, fieldErrors: { subject: expect.any(String), message: expect.any(String) } });
    expect(await openTicketFor(me, { ...valid, files: [{ name: 'x.html', bytes: new TextEncoder().encode('<script>') }] })).toMatchObject({ ok: false, fieldErrors: { attachments: expect.any(String) } });
  });

  it('con las escrituras apagadas lo dice y no crea nada', async () => {
    useMock(false);
    const before = (await billing().listTickets(9001)).total;
    expect(await openTicketFor(me, valid)).toMatchObject({ ok: false, reason: 'writes_disabled', error: expect.stringContaining('todavía no está disponible') });
    expect((await billing().listTickets(9001)).total).toBe(before);
  });
});

describe('soporte · responder y cerrar', () => {
  it('responde a un ticket propio (pasa a «Customer-Reply»)', async () => {
    const r = await replyToTicket(me, '701', { message: 'Ya funciona, ¡gracias!', files: [{ name: 'prueba.txt', bytes: new TextEncoder().encode('ok') }] });
    expect(r).toMatchObject({ ok: true, data: { ticketId: 701 } });
    const t = await billing().getTicket(701);
    expect(t?.status).toBe('Customer-Reply');
    expect(t?.messages.at(-1)).toMatchObject({ author: 'client', attachments: [{ index: 0, filename: 'prueba.txt' }] });
  });

  it('otro cliente no puede responder ni cerrar un ticket ajeno', async () => {
    const before = structuredClone(await billing().getTicket(703));
    expect(await replyToTicket(me, '703', { message: 'Intento de respuesta ajena', files: [] })).toMatchObject({ ok: false, reason: 'not_found' });
    expect(await closeTicketFor(me, '703')).toMatchObject({ ok: false, reason: 'not_found' });
    expect(await billing().getTicket(703)).toEqual(before);
    expect(await replyToTicket(other, '701', { message: 'Intento de respuesta ajena', files: [] })).toMatchObject({ ok: false, reason: 'not_found' });
    for (const bad of ['abc', '-1', '701 OR 1=1', '']) expect(await closeTicketFor(me, bad)).toMatchObject({ ok: false, reason: 'not_found' });
  });

  it('cierra un ticket propio; un ticket cerrado no admite respuestas', async () => {
    expect(await closeTicketFor(me, 701)).toMatchObject({ ok: true });
    expect((await billing().getTicket(701))?.status).toBe('Closed');
    expect(await replyToTicket(me, 701, { message: 'Una cosa más sobre esto', files: [] })).toMatchObject({ ok: false, reason: 'closed' });
  });
});

describe('soporte · adjuntos y lectura', () => {
  it('no se puede pedir el adjunto de una respuesta ajena a través de un ticket propio', async () => {
    expect((await attachmentFor(me, 704, 7042, 0)).ok).toBe(true);
    expect(await attachmentFor(other, 704, 7042, 0)).toMatchObject({ ok: false, reason: 'not_found' });
    // 7031 es una respuesta del ticket 703 (de 9002): con el ticket 701 (propio) no vale.
    expect(await attachmentFor(me, 701, 7031, 0)).toMatchObject({ ok: false, reason: 'not_found' });
    expect(await attachmentFor(me, 703, 7031, 0)).toMatchObject({ ok: false, reason: 'not_found' });
    expect(await attachmentFor(me, 704, 7042, 9)).toMatchObject({ ok: false, reason: 'not_found' });
    expect(await attachmentFor(me, 704, '7042x', '0')).toMatchObject({ ok: false, reason: 'not_found' });
  });

  it('la lista solo trae tickets del cliente, con su departamento', async () => {
    const mine = await ticketsOf(9001);
    expect(mine.length).toBeGreaterThanOrEqual(4);
    expect(mine.every(t => t.clientId === 9001)).toBe(true);
    expect(mine.some(t => t.ticketId === 703)).toBe(false);
    expect(mine.every(t => t.departmentName !== null)).toBe(true);
    expect(mine[0]!.status).toBe('Answered');
  });

  it('la precarga solo acepta servicios y dominios propios', async () => {
    const depts = await billing().listDepartments();
    expect(await resolvePrefill(me, { servicio: '5101', asunto: 'Acceso SSH' }, depts)).toEqual({ related: 'service:5101', relatedRejected: false, subject: 'Acceso SSH', departmentId: 1 });
    expect(await resolvePrefill(me, { servicio: '6101' }, depts)).toMatchObject({ related: null, relatedRejected: true });
    expect(await resolvePrefill(me, { dominio: '8101', departamento: 'facturacion' }, depts)).toMatchObject({ related: 'domain:8101', departmentId: 2 });
    expect(await resolvePrefill(me, { servicio: 'x' }, depts)).toMatchObject({ related: null, relatedRejected: true });
  });
});
