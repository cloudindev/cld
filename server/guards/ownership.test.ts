import { describe, expect, it } from 'vitest';
import { MockBilling } from '../providers/billing/mock';
import { isOwnedBy, parseId, pickOwned } from './ownership-core';

describe('reglas de propiedad', () => {
  it('ids: solo enteros positivos', () => {
    expect(parseId('5101')).toBe(5101);
    expect(parseId(5101)).toBe(5101);
    for (const bad of ['-1', '0', '1.5', 'abc', '5101; DROP', '', null, undefined, '99999999999']) expect(parseId(bad)).toBeNull();
  });

  it('un cliente no puede coger el servicio, dominio, contacto o forma de pago de otro', async () => {
    const b = new MockBilling();
    const own = await b.listServices(9001);
    const foreign = await b.listServices(9002);
    const target = foreign[0]!.serviceId;
    // Aunque la lista tuviera el elemento ajeno (defensa en profundidad), pickOwned exige el clientId.
    expect(pickOwned([...own, ...foreign], target, 9001, s => s.serviceId, s => s.clientId)).toBeNull();
    expect(pickOwned(own, own[0]!.serviceId, 9001, s => s.serviceId, s => s.clientId)?.serviceId).toBe(own[0]!.serviceId);

    const foreignDomain = (await b.listDomains(9002))[0]!;
    expect(pickOwned(await b.listDomains(9001), foreignDomain.domainId, 9001, d => d.domainId, d => d.clientId)).toBeNull();
    const foreignPm = (await b.listPayMethods(9002))[0]!;
    expect(pickOwned(await b.listPayMethods(9001), foreignPm.payMethodId, 9001, p => p.payMethodId, p => p.clientId)).toBeNull();
  });

  it('factura y ticket ajenos', async () => {
    const b = new MockBilling();
    const foreignInvoice = (await b.listInvoices(9002)).invoices[0]!;
    expect(isOwnedBy(await b.getInvoice(foreignInvoice.invoiceId), 9001)).toBe(false);
    expect(isOwnedBy(await b.getInvoice(foreignInvoice.invoiceId), 9002)).toBe(true);
    expect(isOwnedBy(await b.getTicket(703), 9001)).toBe(false);
    expect(isOwnedBy(await b.getTicket(701), 9001)).toBe(true);
    expect(isOwnedBy(null, 9001)).toBe(false);
  });
});
