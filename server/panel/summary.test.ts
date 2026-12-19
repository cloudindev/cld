import { describe, expect, it } from 'vitest';
import { MockBilling } from '../providers/billing/mock';
import { classifyProduct } from './classify';
import { upcomingRenewals, serviceHref, universeHref, universeSections, type Renewal } from './summary';
import type { ClassifiedService } from './services';

describe('resumen', () => {
  it('próximos vencimientos ordenados y sin cancelados', async () => {
    const now = new Date('2026-12-19T10:00:00Z');
    const b = new MockBilling({ now: () => now });
    const services: ClassifiedService[] = (await b.listServices(9001)).map(s => ({ ...s, classification: classifyProduct({ ...s, hasServer: s.serverId !== null }) }));
    const domains = await b.listDomains(9001);
    const r: Renewal[] = upcomingRenewals(services, domains, '2026-12-19', '2027-02-17');
    expect(r.length).toBeGreaterThan(3);
    expect([...r].map(x => x.date)).toEqual([...r].map(x => x.date).sort());
    expect(r.some(x => x.name.includes('Elementor'))).toBe(false);
    expect(r.find(x => x.kind === 'domain')?.href).toMatch(/^\/panel\/dominios\//);
  });
  it('enlaces de ficha por universo', async () => {
    const b = new MockBilling();
    const services = (await b.listServices(9001)).map(s => ({ ...s, classification: classifyProduct({ ...s, hasServer: s.serverId !== null }) }));
    const href = (id: number) => serviceHref(services.find(s => s.serviceId === id)!);
    expect(href(5101)).toBe('/panel/web-cloud/alojamientos/5101/');
    expect(href(5103)).toBe('/panel/web-cloud/correo/5103/');
    expect(href(5201)).toBe('/panel/bare-metal/vps/5201/');
    expect(href(5203)).toBe('/panel/bare-metal/dedicados/5203/');
    expect(href(5204)).toBe('/panel/bare-metal/ip/5204/');
    expect(href(5205)).toBe('/panel/bare-metal/licencias/5205/');
    expect(href(5301)).toBe('/panel/otros/5301/');
  });
  it('accesos por universo: la tarjeta lleva a la primera sección con servicios', () => {
    expect(universeHref('bare-metal', { dedicated: 1 })).toBe('/panel/bare-metal/dedicados/');
    expect(universeHref('bare-metal', {})).toBe('/panel/bare-metal/vps/');
    expect(universeHref('web-cloud', { email: 2 })).toBe('/panel/web-cloud/correo/');
    expect(universeSections({ vps: 1, 'baremetal-addon': 2, agency: 3, ssl: 1 })['bare-metal'][0]!.count).toBe(3);
    expect(universeSections({ agency: 3, ssl: 1 }).otros[0]!.count).toBe(4);
  });
});
