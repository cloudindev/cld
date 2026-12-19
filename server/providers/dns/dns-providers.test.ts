import { describe, expect, it } from 'vitest';
import { kindOf } from '../../dominios/test-errors';
import { dinahostingRowToRecord, DinahostingDns, parseSrvHost } from './dinahosting-dns';
import { DonDominioDns } from './dondominio-dns';
import { decodeRecordKey, encodeRecordKey, parsePriority, parseTtl, toFqdn, toRelativeHost } from './names';
import { PleskDns, pleskToRecord, recordToPlesk } from './plesk-dns';
import { lookupNameservers, PublicDns, type MiniResolver } from './public-dns';

describe('nombres DNS', () => {
  it('relativos y completos', () => {
    expect(toRelativeHost('www.ejemplo.es.', 'ejemplo.es')).toBe('www');
    expect(toRelativeHost('ejemplo.es', 'ejemplo.es')).toBe('@');
    expect(toRelativeHost('_dmarc.EJEMPLO.es', 'ejemplo.es')).toBe('_dmarc');
    expect(toFqdn('@', 'ejemplo.es')).toBe('ejemplo.es');
    expect(toFqdn('mail', 'ejemplo.es')).toBe('mail.ejemplo.es');
    expect(parseTtl('-')).toBe(3600);
    expect(parseTtl('300')).toBe(300);
    expect(parsePriority('-')).toBeNull();
    expect(parsePriority('10')).toBe(10);
    const k = encodeRecordKey({ t: 'A', h: 'www', v: '1.2.3.4' });
    expect(decodeRecordKey(k)).toEqual({ t: 'A', h: 'www', v: '1.2.3.4' });
    expect(decodeRecordKey('%%%')).toBeNull();
  });
});

describe('Plesk DNS', () => {
  const zone = 'ejemplo.es';
  it('conversión de registros', () => {
    expect(pleskToRecord({ id: '7', type: 'MX', host: 'ejemplo.es.', value: 'mail.ejemplo.es.', opt: '10', ttl: null }, zone)).toEqual({ id: '7', type: 'MX', host: '@', value: 'mail.ejemplo.es', ttl: 3600, priority: 10 });
    expect(pleskToRecord({ id: '8', type: 'NS', host: 'ejemplo.es.', value: 'ns1.cloudinhosting.com.', opt: '', ttl: '86400' }, zone)?.readOnly).toBe(true);
    expect(pleskToRecord({ id: '9', type: 'PTR', host: 'x', value: 'y', opt: '' }, zone)).toBeNull();
    expect(recordToPlesk({ type: 'CNAME', host: 'www', value: 'ejemplo.es', ttl: 3600 }, zone)).toEqual({ type: 'CNAME', host: 'www.ejemplo.es.', value: 'ejemplo.es.', opt: '', ttl: 3600 });
    expect(recordToPlesk({ type: 'SRV', host: '_sip._tls', value: '1 443 sip.example.net', ttl: 3600, priority: 100 }, zone)).toMatchObject({ value: 'sip.example.net.', opt: '100 1 443' });
  });

  it('busca el servidor de la zona y no toca ids que no sean de esa zona', async () => {
    const calls: string[] = [];
    const fetchImpl: typeof fetch = async (input, init) => {
      const url = String(input);
      calls.push(`${init?.method} ${url}`);
      if (url.includes('s1.') && url.includes('/api/v2/domains')) return new Response('[]');
      if (url.includes('s2.') && url.includes('/api/v2/domains')) return new Response(JSON.stringify([{ id: 4, name: zone }]));
      if (url.includes('/api/v2/dns/records?domain=')) return new Response(JSON.stringify([{ id: 11, type: 'A', host: `${zone}.`, value: '192.0.2.1', opt: '' }, { id: 12, type: 'NS', host: `${zone}.`, value: 'ns1.cloudinhosting.com.', opt: '' }]));
      return new Response('{}');
    };
    const dns = new PleskDns({ servers: [{ id: 1, host: 's1.example.test', apiKey: 'k'.repeat(10), port: 8443 }, { id: 2, host: 's2.example.test', apiKey: 'k'.repeat(10), port: 8443 }], writeEnabled: true, fetchImpl });
    expect((await dns.listRecords(zone)).map(r => r.id)).toEqual(['11', '12']);
    // Id ajeno a la zona (p. ej. un registro de otro cliente en el mismo servidor): se rechaza sin borrar.
    expect(await kindOf(dns.deleteRecord(zone, '999'))).toBe('not_found');
    expect(await kindOf(dns.deleteRecord(zone, '12'))).toBe('not_found');
    expect(calls.some(c => c.startsWith('DELETE'))).toBe(false);
    await dns.deleteRecord(zone, '11');
    expect(calls.filter(c => c.startsWith('DELETE'))).toEqual(['DELETE https://s2.example.test:8443/api/v2/dns/records/11']);
    // Una zona con caracteres raros no llega a Plesk.
    expect(await kindOf(dns.listRecords('x.es/../../api'))).toBe('not_found');
  });

  it('escrituras apagadas', async () => {
    const dns = new PleskDns({ servers: [], writeEnabled: false, fetchImpl: async () => new Response('[]') });
    expect(await kindOf(dns.resetZone(zone))).toBe('writes_disabled');
  });
});

describe('DonDominio DNS', () => {
  const ok = (responseData: unknown) => new Response(JSON.stringify({ success: true, errorCode: 0, errorCodeMsg: '', action: 'x', version: '1.0.27', responseData }));
  it('lista con nombres relativos, TTL por defecto y NS del apex de solo lectura', async () => {
    const sent: URLSearchParams[] = [];
    const fetchImpl: typeof fetch = async (input, init) => {
      const body = new URLSearchParams(String(init?.body ?? ''));
      sent.push(body);
      if (String(input).endsWith('/service/dnslist/')) {
        return ok({ queryInfo: { page: 1, pageLength: 1000, results: 3, total: 3 }, dns: [
          { entityID: 'SRV1-1', name: 'example.com', type: 'A', ttl: '-', priority: '-', value: '127.0.0.1' },
          { entityID: 'SRV1-2', name: 'www.example.com', type: 'CNAME', ttl: '-', priority: '-', value: 'srv21.example25.com' },
          { entityID: 'SRV1-3', name: 'example.com', type: 'NS', ttl: '-', priority: '-', value: 'ns1.dondominio.com' },
        ] });
      }
      if (String(input).endsWith('/service/dnscreate/')) return ok({ dns: [{ entityID: 'SRV1-9', name: 'mail.example.com', type: 'MX', ttl: '-', priority: '10', value: 'mx.example.com' }] });
      return ok({});
    };
    const dns = new DonDominioDns({ apiUrl: 'https://simple-api.dondominio.net', user: 'u', password: 'p', fetchImpl }, { writeEnabled: true });
    const records = await dns.listRecords('example.com');
    expect(records.map(r => [r.host, r.type, r.ttl, r.readOnly])).toEqual([['@', 'A', 3600, false], ['www', 'CNAME', 3600, false], ['@', 'NS', 3600, true]]);
    expect(await dns.addRecord('example.com', { type: 'MX', host: '@', value: 'mx.example.com', ttl: 3600, priority: 5 })).toEqual({ id: 'SRV1-9' });
    const create = sent.find(b => b.get('type') === 'MX')!;
    expect([create.get('serviceName'), create.get('name'), create.get('priority')]).toEqual(['example.com', 'example.com', '5']);
    expect(await kindOf(dns.deleteRecord('example.com', 'SRV1-3'))).toBe('not_found');
    expect(await kindOf(dns.deleteRecord('example.com', 'OTRO-1'))).toBe('not_found');
  });
});

describe('dinahosting DNS', () => {
  it('filas de la zona → registros con id reversible', () => {
    const a = dinahostingRowToRecord({ type: 'A', hostname: 'www', ip: '192.0.2.5' }, 'ej.com');
    expect(a).toMatchObject({ type: 'A', host: 'www', value: '192.0.2.5' });
    expect(decodeRecordKey(a!.id)).toEqual({ t: 'A', h: 'www', v: '192.0.2.5' });
    expect(dinahostingRowToRecord({ type: 'MX', host: '', address: 'mx.ej.com', priority: '20' }, 'ej.com')).toMatchObject({ host: '@', priority: 20 });
    expect(dinahostingRowToRecord({ type: 'SRV', service: 'sip', protocol: 'tls', priority: 100, weight: 1, port: 443, destination: 'sip.ej.net' }, 'ej.com')).toMatchObject({ host: '_sip._tls', value: '1 443 sip.ej.net', priority: 100 });
    expect(dinahostingRowToRecord({ type: 'URL', hostname: 'x' }, 'ej.com')).toBeNull();
    expect(parseSrvHost('_autodiscover._tcp')).toEqual({ service: 'autodiscover', protocol: 'tcp' });
    expect(parseSrvHost('_inventado._tcp')).toBeNull();
  });

  it('borra con los datos que hay en la zona, no con los del id', async () => {
    const sent: URLSearchParams[] = [];
    const fetchImpl: typeof fetch = async (_i, init) => {
      const body = new URLSearchParams(String(init?.body ?? ''));
      sent.push(body);
      const cmd = body.get('command');
      if (cmd === 'Domain_Zone_GetAll') return new Response(JSON.stringify({ responseCode: 1000, data: [{ type: 'A', hostname: 'www', ip: '192.0.2.5' }] }));
      if (cmd === 'Domain_Dnss_Get') return new Response(JSON.stringify({ responseCode: 1000, data: ['ns.dinahosting.com', 'ns2.dinahosting.com'] }));
      return new Response(JSON.stringify({ responseCode: 1000, data: null }));
    };
    const dns = new DinahostingDns({ apiUrl: 'https://dinahosting.com/special/api.php', user: 'u', password: 'p', fetchImpl }, { writeEnabled: true });
    const [nsRecord, record] = [(await dns.listRecords('ej.com'))[0]!, (await dns.listRecords('ej.com'))[2]!];
    expect(nsRecord.readOnly).toBe(true);
    const forged = encodeRecordKey({ t: 'A', h: 'www', v: '203.0.113.66' });
    expect(await kindOf(dns.deleteRecord('ej.com', forged))).toBe('not_found');
    await dns.deleteRecord('ej.com', record.id);
    const del = sent.find(b => b.get('command') === 'Domain_Zone_DeleteTypeA')!;
    expect([del.get('hostname'), del.get('ip')]).toEqual(['www', '192.0.2.5']);
    expect(await kindOf(dns.addRecord('ej.com', { type: 'CAA', host: '@', value: '0 issue "letsencrypt.org"', ttl: 3600 }))).toBe('unsupported');
  });
});

describe('DNS público', () => {
  const nodata = async () => { throw Object.assign(new Error('ENODATA'), { code: 'ENODATA' }); };
  const resolver: MiniResolver = {
    resolveNs: async () => ['ana.ns.cloudflare.com.', 'bob.ns.cloudflare.com'],
    resolve4: async name => (name === 'ejemplo.org' || name === 'mail.ejemplo.org' ? [{ address: '203.0.113.10', ttl: 300 }] : nodata()),
    resolve6: nodata,
    resolveCname: async name => (name === 'www.ejemplo.org' ? ['ejemplo.org.'] : nodata()),
    resolveMx: async () => [{ exchange: 'mx.ejemplo.org.', priority: 10 }],
    resolveTxt: async name => (name === 'ejemplo.org' ? [['v=spf1 ', '-all']] : name === '_dmarc.ejemplo.org' ? [['v=DMARC1; p=none']] : nodata()),
    resolveCaa: async () => [{ critical: 0, issue: 'letsencrypt.org' }],
    resolveSrv: nodata,
  };

  it('NS reales y zona externa en solo lectura', async () => {
    expect(await lookupNameservers('ejemplo.org', resolver)).toEqual(['ana.ns.cloudflare.com', 'bob.ns.cloudflare.com']);
    expect(await lookupNameservers('no valido', resolver)).toEqual([]);
    const dns = new PublicDns(resolver);
    const records = await dns.listRecords('ejemplo.org');
    expect(records.every(r => r.readOnly)).toBe(true);
    expect(records.map(r => `${r.type} ${r.host} ${r.value}`)).toEqual(expect.arrayContaining([
      'NS @ ana.ns.cloudflare.com', 'A @ 203.0.113.10', 'A mail 203.0.113.10', 'CNAME www ejemplo.org', 'MX @ mx.ejemplo.org', 'TXT @ v=spf1 -all', 'TXT _dmarc v=DMARC1; p=none', 'CAA @ 0 issue "letsencrypt.org"',
    ]));
    expect(await kindOf(dns.addRecord())).toBe('unsupported');
  });
});
