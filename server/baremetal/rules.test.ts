import { describe, expect, it } from 'vitest';
import { classifyProduct } from '../panel/classify';
import { MockBilling } from '../providers/billing/mock';
import type { InfraServer } from '../providers/infra/types';
import { cancellationEligibility, infraOpAllowed, manualTasks } from './rules';
import { anyServiceHref, belongsTo, detailHref, routeOf } from './sections';
import { extractSpecs, isSecretFieldName, specsLine } from './specs';
import { cycleKey, defaultGateway, upgradeCandidates, upgradeEligibility } from './upgrade';

async function demo() {
  const b = new MockBilling();
  const catalog = await b.listProducts();
  const services = (await b.listServices(9001)).map(s => {
    const p = catalog.find(x => x.pid === s.pid);
    return { ...s, classification: classifyProduct({ productName: s.productName, groupName: s.groupName, type: p?.type, module: p?.module, hasServer: s.serverId !== null }) };
  });
  const byId = (id: number) => services.find(s => s.serviceId === id)!;
  return { b, catalog, services, byId };
}

describe('secciones del área', () => {
  it('cada servicio de la demo cae en su ruta', async () => {
    const { byId } = await demo();
    expect(routeOf(byId(5201).classification)).toBe('vps');
    expect(routeOf(byId(5202).classification)).toBe('vps');
    expect(routeOf(byId(5203).classification)).toBe('dedicados');
    expect(routeOf(byId(5204).classification)).toBe('ip');
    expect(routeOf(byId(5205).classification)).toBe('licencias');
    expect(routeOf(byId(5301).classification)).toBe('otros');
    expect(routeOf(byId(5302).classification)).toBe('otros');
    expect(routeOf(byId(5303).classification)).toBe('otros');
    expect(routeOf(byId(5101).classification)).toBeNull();
  });

  it('una ficha con la ruta equivocada no es de esa sección', async () => {
    const { byId } = await demo();
    expect(belongsTo('vps', byId(5203).classification)).toBe(false);
    expect(belongsTo('dedicados', byId(5203).classification)).toBe(true);
    expect(anyServiceHref(5101, byId(5101).classification)).toBe('/panel/web-cloud/alojamientos/5101/');
    expect(detailHref('vps', 5202, 'gestion')).toBe('/panel/bare-metal/vps/5202/gestion/');
  });
});

describe('especificaciones', () => {
  it('saca CPU, RAM, disco y sistema de las opciones de WHMCS', async () => {
    const { byId } = await demo();
    const specs = extractSpecs(byId(5201));
    expect(specs).toMatchObject({ cpu: '2', ram: '4 GB', disk: '80 GB NVMe', os: 'AlmaLinux 9 + Plesk Obsidian' });
    expect(specsLine(specs)).toBe('2 vCPU · 4 GB RAM · 80 GB NVMe');
  });

  it('nunca devuelve un campo con nombre de secreto (contraseña root, clave de licencia)', async () => {
    const { byId } = await demo();
    const vps = extractSpecs(byId(5202));
    const lic = extractSpecs(byId(5205));
    const all = JSON.stringify([vps, lic]);
    expect(all).not.toContain('demo-root-no-es-real');
    expect(all).not.toContain('PLSK.DEMO');
    expect(vps.other).toEqual([{ label: 'Uso previsto', value: 'Tienda online y API de pedidos' }]);
    expect(lic.other).toEqual([{ label: 'IP de la licencia', value: '192.0.2.50' }]);
    for (const name of ['Contraseña root', 'Root password', 'Clave de licencia', 'API key', 'Usuario SSH', 'Token']) expect(isSecretFieldName(name), name).toBe(true);
    for (const name of ['Memoria RAM', 'Sistema operativo', 'Ubicación']) expect(isSecretFieldName(name), name).toBe(false);
  });

  it('limpia los valores «id|texto» de las opciones configurables', () => {
    const specs = extractSpecs({ configOptions: [{ option: 'RAM', value: '12|8 GB' }, { option: 'Vacía', value: '' }], customFields: [] });
    expect(specs.ram).toBe('8 GB');
    expect(specs.other).toEqual([]);
  });
});

describe('cambio de plan', () => {
  it('ciclos de WHMCS', () => {
    expect(cycleKey('Semi-Annually')).toBe('semiannually');
    expect(cycleKey('Monthly')).toBe('monthly');
    expect(cycleKey('Free Account')).toBe('free');
    expect(cycleKey('raro')).toBeNull();
  });

  it('planes del mismo grupo, tipo y sección, con precio en el ciclo del servicio', async () => {
    const { byId, catalog } = await demo();
    expect(upgradeCandidates(byId(5202), catalog).map(c => [c.pid, c.direction])).toEqual([[14, 'up']]);
    expect(upgradeCandidates(byId(5201), catalog).map(c => [c.pid, c.direction])).toEqual([[85, 'down']]);
    // IP y snapshot comparten grupo y tipo, pero no sección: una IP no «sube» a snapshot.
    expect(upgradeCandidates(byId(5204), catalog)).toEqual([]);
    expect(upgradeCandidates(byId(5203), catalog)).toEqual([]);
  });

  it('solo servicios activos con ciclo recurrente', async () => {
    const { byId, catalog } = await demo();
    expect(upgradeEligibility(byId(5203)).ok).toBe(false); // suspendido
    expect(upgradeCandidates({ ...byId(5202), billingCycle: 'One Time' }, catalog)).toEqual([]);
    expect(defaultGateway('banktransfer')).toBe('banktransfer');
    expect(defaultGateway('paypal')).toBe('stripe');
  });
});

describe('cancelación', () => {
  it('activos y suspendidos sí; cancelados, pendientes o ya pedidos no', () => {
    expect(cancellationEligibility({ status: 'Active' }, null).ok).toBe(true);
    expect(cancellationEligibility({ status: 'Suspended' }, null).ok).toBe(true);
    expect(cancellationEligibility({ status: 'Cancelled' }, null).ok).toBe(false);
    expect(cancellationEligibility({ status: 'Terminated' }, null).ok).toBe(false);
    expect(cancellationEligibility({ status: 'Pending' }, null).ok).toBe(false);
    expect(cancellationEligibility({ status: 'Active' }, { requestedAt: '2026-12-01T10:00:00Z', type: 'End of Billing Period' }).ok).toBe(false);
  });
});

describe('operaciones de infraestructura', () => {
  const server: InfraServer = { powerState: 'running', os: 'Debian 12', cpuCores: 2, ramMb: 4096, diskGb: 80, ipv4: [], ipv6: [], location: null, capabilities: ['power', 'console', 'reinstall', 'snapshots'], maxSnapshots: 2, lastTask: null };

  it('sin proveedor, nada; con servicio suspendido, nada', () => {
    expect(infraOpAllowed('reboot', 'Active', null).ok).toBe(false);
    expect(infraOpAllowed('reboot', 'Suspended', server).ok).toBe(false);
  });

  it('según el estado de la máquina y sus capacidades', () => {
    expect(infraOpAllowed('reboot', 'Active', server).ok).toBe(true);
    expect(infraOpAllowed('start', 'Active', server).ok).toBe(false);
    expect(infraOpAllowed('start', 'Active', { ...server, powerState: 'stopped' }).ok).toBe(true);
    expect(infraOpAllowed('stop', 'Active', { ...server, powerState: 'stopped' }).ok).toBe(false);
    expect(infraOpAllowed('reinstall', 'Active', { ...server, powerState: 'installing' }).ok).toBe(false);
    expect(infraOpAllowed('snapshot.create', 'Active', server, 2).ok).toBe(false);
    expect(infraOpAllowed('snapshot.create', 'Active', { ...server, capabilities: ['power'] }).ok).toBe(false);
  });

  it('las gestiones por ticket no repiten lo que ya hace el proveedor', () => {
    const none = manualTasks('vps', 'kvm.demo').map(t => t.title);
    const withInfra = manualTasks('vps', 'kvm.demo', ['power', 'console', 'reinstall', 'snapshots']).map(t => t.title);
    expect(none).toContain('Reiniciar, apagar o encender');
    expect(withInfra).not.toContain('Reiniciar, apagar o encender');
    expect(withInfra).toContain('DNS inverso (rDNS)');
    expect(manualTasks('otros', 'SEO').every(t => t.subject.endsWith('· SEO'))).toBe(true);
  });
});
