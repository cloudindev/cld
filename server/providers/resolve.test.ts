import { describe, expect, it } from 'vitest';
import { resolveDnsKind } from './dns/resolve';
import { MockDns } from './dns/mock';
import { buildPleskCliCall, parsePleskServers, PleskCliRejected } from './hosting/plesk';
import { MockHosting } from './hosting/mock';
import { registrarFromWhmcs } from './registrar/resolve';
import { MockRegistrar } from './registrar/mock';
import { notConfiguredProvider } from './stub';
import type { RegistrarProvider } from './registrar/types';

describe('proveedor DNS por servidores DNS', () => {
  it.each([
    [['ns1.cloudinhosting.com', 'ns2.cloudinhosting.com'], 'plesk', 'match'],
    [['NS1.CLOUDINHOSTING.COM.'], 'plesk', 'match'],
    [['dns1.dondominio.com', 'dns2.dondominio.com'], 'dondominio', 'match'],
    [['ns.dinahosting.com', 'ns2.dinahosting.com'], 'dinahosting', 'match'],
    [['ana.ns.cloudflare.com', 'bob.ns.cloudflare.com'], 'external', 'third-party'],
    [['ns1.cloudinhosting.com', 'ns.dinahosting.com'], 'external', 'mixed'],
    [[], 'external', 'no-nameservers'],
    [['ns1.cloudinhosting.com.malo.example'], 'external', 'third-party'],
  ])('%j → %s', (ns, kind, reason) => expect(resolveDnsKind(ns as string[])).toEqual({ kind, reason }));
});

describe('registrador según WHMCS', () => {
  it('mapea módulos', () => {
    expect(registrarFromWhmcs('dondominio')).toBe('dondominio');
    expect(registrarFromWhmcs('dinahosting')).toBe('dinahosting');
    expect(registrarFromWhmcs('enom')).toBe('whmcs-registrar');
    expect(registrarFromWhmcs('')).toBeNull();
    expect(registrarFromWhmcs(null)).toBeNull();
  });
  it('el simulado permite descubrir dominios sin registrador en WHMCS', async () => {
    expect(await new MockRegistrar('dondominio').hasDomain('espiga-demo.net')).toBe(true);
    expect(await new MockRegistrar('dinahosting').hasDomain('espiga-demo.net')).toBe(false);
    expect(await new MockRegistrar('dondominio').hasDomain('espiga-demo.org')).toBe(false);
  });
});

describe('proveedores sin configurar', () => {
  it('cada método lanza not_configured sin llamar a nada; las propiedades se leen', async () => {
    const p = notConfiguredProvider<RegistrarProvider>('dondominio', { name: 'dondominio', writeEnabled: false, capabilities: [] }, 'pruebas');
    expect(p.name).toBe('dondominio');
    await expect(p.getInfo('x.es')).rejects.toMatchObject({ kind: 'not_configured', provider: 'dondominio' });
  });
});

describe('Plesk', () => {
  it('configuración de servidores', () => {
    expect(parsePleskServers(undefined)).toEqual([]);
    expect(parsePleskServers('[{"id":3,"host":"s3.example.com","apiKey":"12345678"}]')).toEqual([{ id: 3, host: 's3.example.com', apiKey: '12345678', port: 8443 }]);
    expect(() => parsePleskServers('{malo')).toThrow(/no es un JSON/);
    expect(() => parsePleskServers('[{"id":3,"host":"s3 example","apiKey":"12345678"}]')).toThrow();
  });
  it('CLI: solo utilidades y opciones de la lista blanca, parámetros como array', () => {
    expect(buildPleskCliCall('wp-toolkit', ['--list', '-domain-name', 'ejemplo.es'])).toEqual({ utility: 'wp-toolkit', body: { params: ['--list', '-domain-name', 'ejemplo.es'] } });
    expect(() => buildPleskCliCall('server', ['--restart'])).toThrow(PleskCliRejected);
    expect(() => buildPleskCliCall('wp-toolkit', ['--remove'])).toThrow(PleskCliRejected);
    expect(() => buildPleskCliCall('wp-toolkit', ['--list', 'a\nb'])).toThrow(PleskCliRejected);
    expect(() => buildPleskCliCall('extension', ['--exec', 'otra'])).toThrow(PleskCliRejected);
    expect(buildPleskCliCall('extension', ['--exec', 'letsencrypt', 'cli.php']).utility).toBe('extension');
  });
  it('el simulado no deja tocar una suscripción que no existe', async () => {
    const h = new MockHosting();
    await expect(h.listMailboxes({ serverId: 3, domain: 'panaderia-espiga-demo.es' })).resolves.toHaveLength(2);
    await expect(h.listMailboxes({ serverId: 1, domain: 'panaderia-espiga-demo.es' })).rejects.toMatchObject({ kind: 'not_found' });
  });
});

describe('DNS simulado', () => {
  it('externo = solo lectura', async () => {
    const d = new MockDns('external');
    expect((await d.listRecords('ejemplo.org')).length).toBeGreaterThan(3);
    await expect(d.addRecord('ejemplo.org', { type: 'A', host: 'x', value: '192.0.2.1', ttl: 300 })).rejects.toMatchObject({ kind: 'unsupported' });
  });
  it('Plesk: altas y bajas, sin tocar los NS', async () => {
    const d = new MockDns('plesk');
    const { id } = await d.addRecord('ejemplo.es', { type: 'TXT', host: '@', value: 'google-site-verification=x', ttl: 3600 });
    expect((await d.listRecords('ejemplo.es')).some(r => r.id === id)).toBe(true);
    const ns = (await d.listRecords('ejemplo.es')).find(r => r.type === 'NS')!;
    await expect(d.deleteRecord('ejemplo.es', ns.id)).rejects.toMatchObject({ kind: 'not_found' });
  });
});
