import { ProviderError, writesDisabled } from '../errors';
import { DNS_CAPABILITIES } from './real';
import type { DnsKind, DnsProvider, DnsRecord, MailForward, NewDnsRecord, WebRedirect } from './types';

/**
 * DNS simulado. Una instancia por tipo (plesk, dondominio, dinahosting, external). La zona de cada
 * dominio se crea la primera vez que se lee, con la plantilla típica de Cloudin. `external` es de solo
 * lectura: cualquier escritura falla con `unsupported`.
 */

interface Zone {
  records: DnsRecord[];
  redirects: WebRedirect[];
  forwards: MailForward[];
}

function defaultZone(zone: string, kind: DnsKind): DnsRecord[] {
  const ip = kind === 'external' ? '203.0.113.10' : '192.0.2.13';
  const ns = kind === 'plesk' ? ['ns1.cloudinhosting.com', 'ns2.cloudinhosting.com'] : kind === 'dondominio' ? ['dns1.dondominio.com', 'dns2.dondominio.com'] : kind === 'dinahosting' ? ['ns.dinahosting.com', 'ns2.dinahosting.com'] : ['ana.ns.cloudflare.com', 'bob.ns.cloudflare.com'];
  let n = 0;
  const r = (type: DnsRecord['type'], host: string, value: string, priority: number | null = null, readOnly = false): DnsRecord => ({ id: `${zone}-${++n}`, type, host, value, ttl: 3600, priority, readOnly });
  return [
    ...ns.map(v => r('NS', '@', v, null, true)),
    r('A', '@', ip),
    r('A', 'www', ip),
    r('A', 'mail', ip),
    r('MX', '@', `mail.${zone}`, 10),
    r('TXT', '@', `v=spf1 a mx include:_spf.cloudinhosting.com ~all`),
    r('TXT', '_dmarc', 'v=DMARC1; p=none'),
  ];
}

export class MockDns implements DnsProvider {
  readonly kind: DnsKind;
  readonly readOnly: boolean;
  readonly writeEnabled: boolean;
  readonly capabilities;
  private zones = new Map<string, Zone>();
  private seq = 0;

  constructor(kind: DnsKind, options: { writeEnabled?: boolean } = {}) {
    this.kind = kind;
    this.readOnly = kind === 'external';
    this.writeEnabled = !this.readOnly && (options.writeEnabled ?? true);
    this.capabilities = DNS_CAPABILITIES[kind];
  }

  async listRecords(zone: string): Promise<DnsRecord[]> {
    return structuredClone(this.zone(zone).records);
  }

  async addRecord(zone: string, record: NewDnsRecord): Promise<{ id: string }> {
    const z = this.writable(zone, 'addRecord');
    const id = `${zone}-n${++this.seq}`;
    z.records.push({ ...record, id });
    return { id };
  }

  async updateRecord(zone: string, id: string, record: NewDnsRecord): Promise<void> {
    const z = this.writable(zone, 'updateRecord');
    const r = z.records.find(x => x.id === id);
    if (!r || r.readOnly) throw new ProviderError('registro no encontrado', { provider: 'dns', action: 'updateRecord', kind: 'not_found' });
    Object.assign(r, record);
  }

  async deleteRecord(zone: string, id: string): Promise<void> {
    const z = this.writable(zone, 'deleteRecord');
    const r = z.records.find(x => x.id === id);
    if (!r || r.readOnly) throw new ProviderError('registro no encontrado', { provider: 'dns', action: 'deleteRecord', kind: 'not_found' });
    z.records = z.records.filter(x => x.id !== id);
  }

  async resetZone(zone: string): Promise<void> {
    this.writable(zone, 'resetZone').records = defaultZone(zone, this.kind);
  }

  async listWebRedirects(zone: string): Promise<WebRedirect[]> {
    return structuredClone(this.zone(zone).redirects);
  }

  async addWebRedirect(zone: string, redirect: Omit<WebRedirect, 'id'>): Promise<{ id: string }> {
    const id = `r${++this.seq}`;
    this.writable(zone, 'addWebRedirect').redirects.push({ ...redirect, id });
    return { id };
  }

  async deleteWebRedirect(zone: string, id: string): Promise<void> {
    const z = this.writable(zone, 'deleteWebRedirect');
    z.redirects = z.redirects.filter(r => r.id !== id);
  }

  async listMailForwards(zone: string): Promise<MailForward[]> {
    return structuredClone(this.zone(zone).forwards);
  }

  async addMailForward(zone: string, forward: Omit<MailForward, 'id'>): Promise<{ id: string }> {
    const id = `f${++this.seq}`;
    this.writable(zone, 'addMailForward').forwards.push({ ...forward, id });
    return { id };
  }

  async deleteMailForward(zone: string, id: string): Promise<void> {
    const z = this.writable(zone, 'deleteMailForward');
    z.forwards = z.forwards.filter(f => f.id !== id);
  }

  // ─── añadido por el área «dominios» (2026-12-19): parking ─────────────────
  private parking = new Map<string, boolean>();

  async getParking(zone: string): Promise<{ enabled: boolean }> {
    if (!this.capabilities.includes('parking')) throw new ProviderError('sin parking', { provider: 'dns', action: 'getParking', kind: 'unsupported' });
    return { enabled: this.parking.get(zone.toLowerCase()) ?? false };
  }

  async setParking(zone: string, enabled: boolean): Promise<void> {
    if (!this.capabilities.includes('parking')) throw new ProviderError('sin parking', { provider: 'dns', action: 'setParking', kind: 'unsupported' });
    this.writable(zone, 'setParking');
    this.parking.set(zone.toLowerCase(), enabled);
  }

  private zone(name: string): Zone {
    const key = name.toLowerCase();
    let z = this.zones.get(key);
    if (!z) {
      z = { records: defaultZone(key, this.kind), redirects: [], forwards: [] };
      this.zones.set(key, z);
    }
    return z;
  }

  private writable(name: string, action: string): Zone {
    if (this.readOnly) throw new ProviderError('zona externa: solo lectura', { provider: 'dns', action, kind: 'unsupported' });
    if (!this.writeEnabled) throw writesDisabled(this.kind === 'plesk' ? 'plesk' : this.kind === 'external' ? 'dns' : this.kind, action);
    return this.zone(name);
  }
}
