import { ProviderError, writesDisabled } from '../errors';
import { DINAHOSTING_CAPABILITIES } from './dinahosting';
import { DONDOMINIO_CAPABILITIES } from './dondominio';
import type {
  ContactRole,
  DomainAvailabilityResult,
  DsRecord,
  GlueRecord,
  RegisterDomainInput,
  RegistrarContact,
  RegistrarDomainInfo,
  RegistrarName,
  RegistrarProvider,
  TransferCheckResult,
  TransferDomainInput,
} from './types';

/**
 * Registrador simulado (sirve de DonDominio o de dinahosting según `name`). Los dominios de la demo:
 *  - DonDominio: panaderia-espiga-demo.es, espiga-antigua-demo.es, taller-otro-demo.es y espiga-demo.net
 *    (este último sin registrador en WHMCS: sirve para probar el descubrimiento por API).
 *  - dinahosting: blog-espiga-demo.com.
 *  - espiga-demo.org no está en ninguno: registrador desconocido → solo lectura + ticket.
 */

interface MockDomainState {
  info: RegistrarDomainInfo;
  contacts: Partial<Record<ContactRole, RegistrarContact>>;
  ds: DsRecord[];
  glue: GlueRecord[];
}

const OWNER: RegistrarContact = {
  type: 'organization',
  firstName: 'Lucía',
  lastName: 'Martín Demo',
  organization: 'Panadería La Espiga Demo S.L.',
  identNumber: 'B00000001',
  email: 'demo@cloudin.test',
  phone: '+34.600000001',
  address: 'Calle Inventada 12, bajo',
  city: 'Oviedo',
  state: 'Asturias',
  postcode: '33001',
  country: 'ES',
};

const SEED: Record<'dondominio' | 'dinahosting', { domain: string; ns: string[]; days: number; status?: string }[]> = {
  dondominio: [
    { domain: 'panaderia-espiga-demo.es', ns: ['ns1.cloudinhosting.com', 'ns2.cloudinhosting.com'], days: 42 },
    { domain: 'espiga-antigua-demo.es', ns: ['dns1.dondominio.com', 'dns2.dondominio.com'], days: -20, status: 'expired' },
    { domain: 'taller-otro-demo.es', ns: ['ns1.cloudinhosting.com', 'ns2.cloudinhosting.com'], days: 60 },
    { domain: 'espiga-demo.net', ns: ['ns1.cloudinhosting.com', 'ns2.cloudinhosting.com'], days: 150 },
  ],
  dinahosting: [{ domain: 'blog-espiga-demo.com', ns: ['ns.dinahosting.com', 'ns2.dinahosting.com'], days: 25 }],
};

export class MockRegistrar implements RegistrarProvider {
  readonly name: RegistrarName;
  readonly writeEnabled: boolean;
  readonly capabilities;
  private domains = new Map<string, MockDomainState>();

  constructor(name: 'dondominio' | 'dinahosting', options: { writeEnabled?: boolean } = {}) {
    this.name = name;
    this.writeEnabled = options.writeEnabled ?? true;
    this.capabilities = name === 'dondominio' ? DONDOMINIO_CAPABILITIES : DINAHOSTING_CAPABILITIES;
    for (const d of SEED[name]) {
      this.domains.set(d.domain, {
        info: {
          domain: d.domain,
          status: d.status ?? 'active',
          expiresAt: new Date(Date.now() + d.days * 86_400_000).toISOString().slice(0, 10),
          locked: true,
          privacy: false,
          autoRenewAtRegistrar: false,
          nameservers: d.ns,
          dnssec: false,
        },
        contacts: { owner: { ...OWNER }, admin: { ...OWNER }, tech: { ...OWNER } },
        ds: [],
        glue: [],
      });
    }
  }

  async hasDomain(domain: string): Promise<boolean> {
    return this.domains.has(domain.toLowerCase());
  }

  async checkAvailability(domains: readonly string[]): Promise<DomainAvailabilityResult[]> {
    return domains.map(raw => {
      const domain = raw.toLowerCase();
      const taken = this.domains.has(domain) || /ocupado|google|cloudin/.test(domain);
      const premium = /^(vip|top|best)\./.test(domain);
      return { domain, available: !taken, premium, costCents: taken ? null : domain.endsWith('.es') ? 650 : 900, reason: taken ? 'Registrado' : null };
    });
  }

  async getInfo(domain: string): Promise<RegistrarDomainInfo> {
    return structuredClone(this.get(domain, 'getInfo').info);
  }

  async register(input: RegisterDomainInput): Promise<{ expiresAt: string | null }> {
    this.assertWrite('register');
    if (this.domains.has(input.domain)) throw new ProviderError('dominio no disponible', { provider: this.name, action: 'register', kind: 'api_error' });
    const expiresAt = new Date(Date.now() + input.years * 365 * 86_400_000).toISOString().slice(0, 10);
    this.domains.set(input.domain, {
      info: { domain: input.domain, status: 'active', expiresAt, locked: true, privacy: input.privacy ?? false, autoRenewAtRegistrar: false, nameservers: [...input.nameservers], dnssec: false },
      contacts: { owner: input.owner, admin: input.owner, tech: input.owner },
      ds: [],
      glue: [],
    });
    return { expiresAt };
  }

  async transfer(input: TransferDomainInput): Promise<{ status: string }> {
    this.assertWrite('transfer');
    if (input.authCode.length < 6) throw new ProviderError('authcode no válido', { provider: this.name, action: 'transfer', kind: 'api_error' });
    return { status: 'pending-transfer' };
  }

  async renew(domain: string, years: number): Promise<{ expiresAt: string | null }> {
    this.assertWrite('renew');
    const d = this.get(domain, 'renew');
    const base = d.info.expiresAt ? new Date(d.info.expiresAt) : new Date();
    d.info.expiresAt = new Date(base.getTime() + years * 365 * 86_400_000).toISOString().slice(0, 10);
    d.info.status = 'active';
    return { expiresAt: d.info.expiresAt };
  }

  async getNameservers(domain: string): Promise<string[]> {
    return [...this.get(domain, 'getNameservers').info.nameservers];
  }

  async setNameservers(domain: string, nameservers: readonly string[]): Promise<void> {
    this.assertWrite('setNameservers');
    this.get(domain, 'setNameservers').info.nameservers = [...nameservers];
  }

  async setLock(domain: string, locked: boolean): Promise<void> {
    this.assertWrite('setLock');
    this.get(domain, 'setLock').info.locked = locked;
  }

  async getAuthCode(domain: string): Promise<string> {
    this.get(domain, 'getAuthCode');
    return `DEMO-${this.name.slice(0, 3).toUpperCase()}-${domain.length}X7Q`;
  }

  async getContacts(domain: string): Promise<Partial<Record<ContactRole, RegistrarContact>>> {
    return structuredClone(this.get(domain, 'getContacts').contacts);
  }

  async updateContacts(domain: string, contacts: Partial<Record<ContactRole, RegistrarContact>>): Promise<void> {
    this.assertWrite('updateContacts');
    const d = this.get(domain, 'updateContacts');
    d.contacts = { ...d.contacts, ...structuredClone(contacts) };
  }

  async setPrivacy(domain: string, enabled: boolean): Promise<void> {
    this.assertWrite('setPrivacy');
    this.get(domain, 'setPrivacy').info.privacy = enabled;
  }

  async listDsRecords(domain: string): Promise<DsRecord[]> {
    return structuredClone(this.get(domain, 'listDsRecords').ds);
  }

  async addDsRecord(domain: string, record: DsRecord): Promise<void> {
    this.assertWrite('addDsRecord');
    const d = this.get(domain, 'addDsRecord');
    d.ds.push({ ...record });
    d.info.dnssec = true;
  }

  async removeDsRecord(domain: string, record: DsRecord): Promise<void> {
    this.assertWrite('removeDsRecord');
    const d = this.get(domain, 'removeDsRecord');
    d.ds = d.ds.filter(r => !(r.keyTag === record.keyTag && r.digest === record.digest));
    d.info.dnssec = d.ds.length > 0;
  }

  async listGlueRecords(domain: string): Promise<GlueRecord[]> {
    return structuredClone(this.get(domain, 'listGlueRecords').glue);
  }

  // ─── añadido por el área «dominios» (2026-12-19) ──────────────────────────
  async checkTransfer(domain: string): Promise<TransferCheckResult> {
    const name = domain.toLowerCase();
    // Regla del simulado: los de nuestra cuenta y los que contienen «bloqueado» no se pueden transferir;
    // los que contienen «libre» o «nuevo» no están registrados (p. ej. ocupado-bloqueado.com → bloqueado).
    const blocked = this.domains.has(name) || /bloqueado/.test(name);
    const free = /libre|nuevo/.test(name);
    if (free) return { domain: name, transferable: false, reason: 'El dominio no está registrado', costCents: null };
    return { domain: name, transferable: !blocked, reason: blocked ? 'Dominio bloqueado o ya en esta cuenta' : null, costCents: blocked ? null : name.endsWith('.es') ? 650 : 900 };
  }

  async addGlueRecord(domain: string, record: GlueRecord): Promise<void> {
    this.assertWrite('addGlueRecord');
    const d = this.get(domain, 'addGlueRecord');
    d.glue = [...d.glue.filter(g => g.host !== record.host), { host: record.host, ips: [...record.ips] }];
  }

  async removeGlueRecord(domain: string, host: string): Promise<void> {
    this.assertWrite('removeGlueRecord');
    const d = this.get(domain, 'removeGlueRecord');
    d.glue = d.glue.filter(g => g.host !== host);
  }

  private get(domain: string, action: string): MockDomainState {
    const d = this.domains.get(domain.toLowerCase());
    if (!d) throw new ProviderError('dominio no encontrado en el registrador', { provider: this.name, action, kind: 'not_found' });
    return d;
  }

  private assertWrite(action: string): void {
    if (!this.writeEnabled) throw writesDisabled(this.name, action);
  }
}
