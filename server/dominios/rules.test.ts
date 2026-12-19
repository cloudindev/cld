import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { resetEnvCache } from '../env';
import { newDomainRegistrar, resetProviders } from '../providers';
import { ProviderError } from '../providers/errors';
import type { DnsRecord } from '../providers/dns/types';
import { candidatesFor, checkoutHref, checkTransfer, searchDomains } from './availability';
import { planTemplate, templateRecords } from './templates';
import { contactSchema, dnsRecordInputSchema, dsRecordSchema, nameserversSchema, normaliseDomainName, toNewDnsRecord, webRedirectSchema } from './validation';
import { canRequestRenewal, domainTabs, expiryInfo, recordTypesFor } from './view';

describe('nombres de dominio', () => {
  it.each([
    ['MiDominio.ES', 'midominio.es'],
    ['https://www.midominio.es/contacto', 'midominio.es'],
    ['españa.com', 'xn--espaa-rta.com'],
    ['sub.dominio.co.uk', 'sub.dominio.co.uk'],
  ])('%s → %s', (raw, out) => expect(normaliseDomainName(raw)).toBe(out));
  it.each(['', 'sinpunto', '-malo.es', 'a..b.es', 'x.1', `${'a'.repeat(64)}.es`, 'hola mundo.es'])('rechaza %j', raw => expect(normaliseDomainName(raw)).toBeNull());
});

describe('registros DNS', () => {
  const parse = (v: Record<string, unknown>) => dnsRecordInputSchema.safeParse(v);
  it('valida cada tipo', () => {
    expect(parse({ type: 'A', host: 'www', value: '192.0.2.1' }).success).toBe(true);
    expect(parse({ type: 'A', host: 'www', value: '192.0.2' }).success).toBe(false);
    expect(parse({ type: 'AAAA', host: '@', value: '2001:db8::1' }).success).toBe(true);
    expect(parse({ type: 'MX', host: '@', value: 'mail.ejemplo.es', priority: '10' }).success).toBe(true);
    expect(parse({ type: 'MX', host: '@', value: 'no valido', priority: '10' }).success).toBe(false);
    expect(parse({ type: 'TXT', host: '_dmarc', value: 'v=DMARC1; p=none' }).success).toBe(true);
    expect(parse({ type: 'TXT', host: '@', value: 'linea\nnueva' }).success).toBe(false);
    expect(parse({ type: 'CNAME', host: '@', value: 'x.ejemplo.es' }).success).toBe(false);
    expect(parse({ type: 'SRV', host: 'sip', value: 'sip.ejemplo.es', priority: 1, weight: 1, port: 5060 }).success).toBe(false);
    expect(parse({ type: 'NS', host: '@', value: 'ns.ejemplo.es' }).success).toBe(false);
    expect(parse({ type: 'A', host: 'a.*.b', value: '192.0.2.1' }).success).toBe(false);
    expect(parse({ type: 'A', host: '*.tienda', value: '192.0.2.1' }).success).toBe(true);
    expect(parse({ type: 'A', host: 'www', value: '192.0.2.1', ttl: '10' }).success).toBe(false);
  });
  it('SRV y CAA se convierten al formato del proveedor', () => {
    const srv = dnsRecordInputSchema.parse({ type: 'SRV', host: '_sip._tls', value: 'sipdir.online.lync.com.', priority: '100', weight: '1', port: '443' });
    expect(toNewDnsRecord(srv)).toEqual({ type: 'SRV', host: '_sip._tls', value: '1 443 sipdir.online.lync.com', ttl: 3600, priority: 100 });
    const caa = dnsRecordInputSchema.parse({ type: 'CAA', host: '@', flag: '0', tag: 'issue', value: 'letsencrypt.org' });
    expect(toNewDnsRecord(caa).value).toBe('0 issue "letsencrypt.org"');
    const txt = dnsRecordInputSchema.parse({ type: 'TXT', host: '', value: '"v=spf1 -all"' });
    expect(toNewDnsRecord(txt)).toMatchObject({ host: '@', value: 'v=spf1 -all' });
  });
  it('servidores DNS, DS y redirecciones', () => {
    expect(nameserversSchema.parse(['NS1.cloudinhosting.com.', 'ns2.cloudinhosting.com', ''])).toEqual(['ns1.cloudinhosting.com', 'ns2.cloudinhosting.com']);
    expect(nameserversSchema.safeParse(['a.example.com', 'a.example.com']).success).toBe(false);
    expect(nameserversSchema.safeParse(Array.from({ length: 8 }, (_, i) => `ns${i}.example.com`)).success).toBe(false);
    expect(dsRecordSchema.safeParse({ keyTag: 1, algorithm: 13, digestType: 2, digest: 'ab'.repeat(32) }).success).toBe(true);
    expect(dsRecordSchema.safeParse({ keyTag: 1, algorithm: 13, digestType: 2, digest: 'ab'.repeat(20) }).success).toBe(false);
    expect(webRedirectSchema.parse({ source: 'www', target: 'https://ejemplo.com/', type: '301' })).toEqual({ source: 'www', target: 'https://ejemplo.com/', type: 301 });
    expect(webRedirectSchema.safeParse({ source: '@', target: 'javascript:alert(1)', type: '301' }).success).toBe(false);
  });
  it('contactos: NIF y CP en España, teléfono a formato de registrador', () => {
    const ok = contactSchema.safeParse({ type: 'individual', firstName: 'Ana', lastName: 'Prueba', email: 'ana@example.test', phone: '600 000 000', address: 'Calle Falsa 1', city: 'Oviedo', state: 'Asturias', postcode: '33001', country: 'es', identNumber: '12345678Z' });
    expect(ok.success && ok.data.phone).toBe('+34.600000000');
    const bad = contactSchema.safeParse({ type: 'organization', firstName: 'Ana', lastName: 'P', email: 'ana@example.test', phone: '600000000', address: 'Calle 1', city: 'X', state: 'Y', postcode: '99999', country: 'ES', identNumber: 'B1234' });
    expect(bad.success).toBe(false);
    expect(bad.error?.issues.map(i => i.path[0]).sort()).toEqual(['identNumber', 'organization', 'postcode']);
  });
});

describe('plantillas de correo', () => {
  const rec = (id: string, type: DnsRecord['type'], host: string, value: string, readOnly = false): DnsRecord => ({ id, type, host, value, ttl: 3600, priority: type === 'MX' ? 10 : null, readOnly });
  it('Google: quita MX y SPF anteriores, deja lo demás', () => {
    const plan = planTemplate('google-workspace', 'ej.es', [rec('1', 'MX', '@', 'mail.ej.es'), rec('2', 'TXT', '@', 'v=spf1 a mx ~all'), rec('3', 'TXT', '_dmarc', 'v=DMARC1; p=none'), rec('4', 'A', '@', '192.0.2.1'), rec('5', 'NS', '@', 'ns1.x', true)]);
    expect(plan.remove.map(r => r.id)).toEqual(['1', '2']);
    expect(plan.add.map(r => `${r.type} ${r.value}`)).toEqual(['MX smtp.google.com', 'TXT v=spf1 include:_spf.google.com ~all']);
  });
  it('Microsoft 365: MX con el dominio con guiones y autodiscover; idempotente', () => {
    const recs = templateRecords('microsoft-365', 'mi.dominio.es');
    expect(recs[0]).toMatchObject({ type: 'MX', value: 'mi-dominio-es.mail.protection.outlook.com', priority: 0 });
    const current = recs.map((r, i) => ({ ...r, id: String(i) }));
    expect(planTemplate('microsoft-365', 'mi.dominio.es', current)).toEqual({ remove: [], add: [] });
  });
});

describe('presentación', () => {
  const now = new Date('2026-12-19T10:00:00Z');
  it('vencimientos', () => {
    expect(expiryInfo('2027-03-01', now)).toMatchObject({ tone: 'success', days: 72 });
    expect(expiryInfo('2027-01-10', now)).toMatchObject({ tone: 'warning', label: 'Quedan 22 días' });
    expect(expiryInfo('2026-12-18', now)).toMatchObject({ tone: 'danger', label: 'Caducó hace 1 día' });
    expect(expiryInfo(null, now).tone).toBe('neutral');
  });
  it('renovación, tipos por zona y pestañas', () => {
    expect(canRequestRenewal({ status: 'Expired' })).toBe(true);
    expect(canRequestRenewal({ status: 'Pending Transfer' })).toBe(false);
    expect(recordTypesFor('external')).toEqual([]);
    expect(recordTypesFor('dinahosting')).not.toContain('CAA');
    expect(domainTabs('ej.es').map(t => t.href)).toContain('/panel/dominios/ej.es/zona/');
  });
});

describe('disponibilidad y precios', () => {
  const saved = { ...process.env };
  beforeEach(() => {
    process.env.USE_MOCK_PROVIDERS = 'true';
    resetEnvCache();
    resetProviders();
  });
  afterEach(() => {
    process.env = { ...saved };
    resetEnvCache();
    resetProviders();
  });

  it('candidatos: el exacto primero y las extensiones que vendemos', () => {
    expect(candidatesFor('Mi Panadería', ['.es'])).toEqual([]);
    expect(candidatesFor('panaderia', ['.es', '.com'])).toEqual(['panaderia.es', 'panaderia.com']);
    expect(candidatesFor('https://www.panaderia.net/', ['.es', '.net'])).toEqual(['panaderia.net', 'panaderia.es']);
  });

  it('ofertas con precio de venta de WHMCS (no el coste del registrador)', async () => {
    const { offers, source } = await searchDomains('mi-pan-nuevo.es');
    expect(source).toBe('registrar');
    const es = offers.find(o => o.domain === 'mi-pan-nuevo.es')!;
    expect(es).toMatchObject({ available: true, registerCents: 995, currency: 'EUR', note: null });
    const taken = (await searchDomains('panaderia-espiga-demo.es')).offers[0]!;
    expect(taken).toMatchObject({ available: false });
    expect(taken.note).toContain('transferirlo');
  });

  it('si DonDominio falla (reenviador caído, IP sin autorizar…), la búsqueda sigue con WHMCS', async () => {
    const reg = newDomainRegistrar();
    vi.spyOn(reg, 'checkAvailability').mockRejectedValue(new ProviderError('proxy: not configured', { provider: 'dondominio', action: 'domain/check', kind: 'server_error', httpStatus: 500 }));
    const { offers, source } = await searchDomains('mi-pan-nuevo.es');
    expect(source).toBe('whmcs');
    expect(offers.length).toBeGreaterThan(0);
    expect(offers.some(o => o.available !== null)).toBe(true);
  });

  it('transferencias y enlace a la compra', async () => {
    expect(await checkTransfer('mi-web-de-fuera.com')).toMatchObject({ status: 'ok', transferCents: 1395 });
    expect(await checkTransfer('ocupado-bloqueado.com')).toMatchObject({ status: 'blocked' });
    expect(await checkTransfer('dominio-libre.es')).toMatchObject({ status: 'not-registered' });
    expect(await checkTransfer('raro.zz')).toMatchObject({ status: 'not-sold' });
    expect(await checkTransfer('no es un dominio')).toBeNull();
    expect(checkoutHref({ domain: 'x.es', kind: 'transfer' })).toBe('/comprar/?dominio=x.es&tipo=transferencia');
    expect(checkoutHref({ domain: 'x.es', kind: 'register', years: 2 })).toBe('/comprar/?dominio=x.es&tipo=registro&anos=2');
  });
});
