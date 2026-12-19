import { describe, expect, it } from 'vitest';
import { MockBilling } from './mock';
import { DEMO_PASSWORD } from './mock-data';

describe('MockBilling (datos de la demo)', () => {
  it('acceso de la demo', async () => {
    const b = new MockBilling();
    const ok = await b.validateLogin('demo@cloudin.test', DEMO_PASSWORD);
    expect(ok).not.toBeNull();
    expect(await b.validateLogin('demo@cloudin.test', 'mala')).toBeNull();
    expect(await b.clientsForUser({ userId: ok!.userId, email: 'demo@cloudin.test' })).toEqual([{ clientId: 9001, isOwner: true }]);
  });

  it('cada cliente solo ve lo suyo', async () => {
    const b = new MockBilling();
    const s1 = await b.listServices(9001);
    const s2 = await b.listServices(9002);
    expect(s1.length).toBeGreaterThan(5);
    expect(s1.every(s => s.clientId === 9001)).toBe(true);
    expect(s2.every(s => s.clientId === 9002)).toBe(true);
    expect((await b.listTickets(9001)).tickets.some(t => t.subject.includes('otro cliente'))).toBe(false);
  });

  it('tiene facturas pendientes, vencidas y saldo', async () => {
    const b = new MockBilling();
    const unpaid = await b.listInvoices(9001, { status: 'Unpaid' });
    expect(unpaid.total).toBe(2);
    const details = await b.getClientDetails(9001);
    expect(details.creditCents).toBe(1500);
    expect(details.stats?.overdueInvoices).toBe(1);
  });

  it('respeta el interruptor de escritura', async () => {
    const b = new MockBilling({ writeEnabled: false });
    await expect(b.openTicket({ clientId: 9001, departmentId: 1, subject: 'x', message: 'y', priority: 'Low' })).rejects.toMatchObject({ kind: 'writes_disabled' });
  });

  it('pedido nuevo con dominio: crea factura y dominio pendiente', async () => {
    const b = new MockBilling();
    const r = await b.addOrder({ clientId: 9001, paymentMethod: 'stripe', domains: [{ domain: 'nuevo-demo.es', type: 'register', years: 1 }] });
    expect(r.invoiceId).not.toBeNull();
    const inv = await b.getInvoice(r.invoiceId!);
    expect(inv?.totalCents).toBe(Math.round(995 * 1.21));
    expect((await b.listDomains(9001)).some(d => d.domain === 'nuevo-demo.es' && d.registrar === 'dondominio')).toBe(true);
  });
});
