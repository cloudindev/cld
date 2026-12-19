import { z } from 'zod';
import { env } from '../../env';
import { log } from '../../log';
import { isProviderError, unsupported, writesDisabled } from '../errors';
import { notConfiguredProvider } from '../stub';
import { dhAny, dhBool, dhString, DinahostingApi, structFields, type DinahostingConfig } from './dinahosting-api';
import { registrarApiLive, registrarProxyFromEnv } from './form-transport';
import type { ContactRole, DomainAvailabilityResult, GlueRecord, RegistrarCapability, RegistrarContact, RegistrarDomainInfo, RegistrarProvider } from './types';

/**
 * Cliente real de dinahosting (https://dinahosting.com/api/documentation). 11 dominios de WHMCS tienen
 * dinahosting como registrador. ESTADO: implementado según la documentación pública y probado contra
 * respuestas simuladas (dinahosting.test.ts). Las credenciales que hay en .env.local NO se han usado:
 * la primera prueba real debe ser de lectura y con la IP del reenviador dada de alta en dinahosting.
 *
 * Correspondencia:
 *  - hasDomain / getInfo → `Domain_GetExpirationDate`, `Domain_Status_IsLocked`, `Domain_WhoisPrivacy_Get`, `Domain_Dnss_Get`
 *  - checkAvailability → `Domain_CheckForRegister` · renew → `Billing_Renew_Domain` (cobra del saldo de la cuenta)
 *  - nameservers → `Domain_Dnss_Get` / `Domain_Dnss_Set` · lock → `Domain_Status_Lock` / `Domain_Status_Unlock`
 *  - authcode → `Domain_GetAuthcode` · contactos → `Domain_Contacts_GetAll` / `Domain_Contacts_SetAll`
 *  - privacidad → `Domain_WhoisPrivacy_Set` · glue (solo lectura) → `Domain_NameServer_GetAll`
 *  - register / transfer: no (los dominios nuevos van por DonDominio) · DNSSEC: la API no lo ofrece.
 */
export const DINAHOSTING_CAPABILITIES: readonly RegistrarCapability[] = [
  'info', 'availability', 'renew', 'nameservers', 'lock', 'authcode', 'contacts', 'privacy', 'glue',
];

const ROLE_PREFIX: Record<ContactRole, string> = { owner: 'Owner', admin: 'Admin', tech: 'Tech', billing: 'Billing' };

/** Contacto de dinahosting (claves `<Rol>FirstName`…) → contacto del panel. */
export function contactFromDinahosting(prefix: string, data: Record<string, unknown>): RegistrarContact | null {
  const get = (k: string): string => {
    const v = data[`${prefix}${k}`];
    return typeof v === 'string' ? v : typeof v === 'number' ? String(v) : '';
  };
  if (!get('FirstName') && !get('EmailAddress') && !get('OrganizationName')) return null;
  const org = get('OrganizationName');
  return {
    type: org ? 'organization' : 'individual',
    firstName: get('FirstName'),
    lastName: get('LastName'),
    organization: org || null,
    identNumber: get('Identification') || null,
    email: get('EmailAddress'),
    phone: get('Phone'),
    address: get('Address1'),
    city: get('City'),
    state: get('StateProvince'),
    postcode: get('PostalCode'),
    country: get('Country'),
  };
}

export function contactToDinahosting(prefix: string, c: RegistrarContact): Record<string, string | null> {
  return {
    [`${prefix}FirstName`]: c.firstName,
    [`${prefix}LastName`]: c.lastName,
    [`${prefix}OrganizationName`]: c.type === 'organization' ? (c.organization ?? '') : null,
    [`${prefix}Address1`]: c.address,
    [`${prefix}City`]: c.city,
    [`${prefix}StateProvince`]: c.state,
    [`${prefix}PostalCode`]: c.postcode,
    [`${prefix}Country`]: c.country.toUpperCase(),
    [`${prefix}Phone`]: c.phone,
    [`${prefix}EmailAddress`]: c.email,
    [`${prefix}Identification`]: c.identNumber,
  };
}

/** La privacidad llega como booleano o como estructura con `active`/`enabled`/`status`. */
export function privacyFrom(value: unknown): boolean | null {
  if (typeof value === 'boolean') return value;
  if (value && typeof value === 'object') {
    const o = value as Record<string, unknown>;
    for (const k of ['active', 'enabled', 'isActive', 'status', 'enable']) {
      const v = o[k];
      if (typeof v === 'boolean') return v;
      if (v === 1 || v === '1' || v === 'active' || v === 'true') return true;
      if (v === 0 || v === '0' || v === 'inactive' || v === 'false') return false;
    }
  }
  return null;
}

const nsListSchema = z.union([z.array(z.string()), z.record(z.string())]).transform(v => (Array.isArray(v) ? v : Object.values(v)));
const glueSchema = z.array(z.record(z.unknown())).catch([]);

export class DinahostingRegistrar implements RegistrarProvider {
  readonly name = 'dinahosting' as const;
  readonly capabilities = DINAHOSTING_CAPABILITIES;
  readonly writeEnabled: boolean;
  private readonly api: DinahostingApi;

  constructor(config: DinahostingConfig, options: { writeEnabled: boolean }) {
    this.api = new DinahostingApi(config);
    this.writeEnabled = options.writeEnabled;
  }

  async hasDomain(domain: string): Promise<boolean> {
    try {
      await this.api.call('Domain_GetExpirationDate', { domain: domain.toLowerCase() }, dhAny);
      return true;
    } catch (error) {
      if (isProviderError(error) && error.kind === 'not_found') return false;
      throw error;
    }
  }

  async checkAvailability(domains: readonly string[]): Promise<DomainAvailabilityResult[]> {
    const out: DomainAvailabilityResult[] = [];
    for (const raw of domains.slice(0, 12)) {
      const domain = raw.toLowerCase();
      const available = await this.api.call('Domain_CheckForRegister', { domain }, dhBool);
      out.push({ domain, available, premium: false, costCents: null, reason: available ? null : 'Registrado' });
    }
    return out;
  }

  async getInfo(domain: string): Promise<RegistrarDomainInfo> {
    const name = domain.toLowerCase();
    const [expires, locked, privacy, nameservers] = await Promise.all([
      this.api.call('Domain_GetExpirationDate', { domain: name }, dhString),
      this.api.call('Domain_Status_IsLocked', { domain: name }, dhBool).catch(() => null),
      this.api.call('Domain_WhoisPrivacy_Get', { domain: name }, dhAny).then(privacyFrom).catch(() => null),
      this.getNameservers(name),
    ]);
    const expiresAt = /^\d{4}-\d{2}-\d{2}/.test(expires) ? expires.slice(0, 10) : null;
    const isExpired = expiresAt !== null && expiresAt < new Date().toISOString().slice(0, 10);
    return { domain: name, status: isExpired ? 'expired' : 'active', expiresAt, locked, privacy, autoRenewAtRegistrar: null, nameservers, dnssec: null };
  }

  async register(): Promise<{ expiresAt: string | null }> {
    throw unsupported('dinahosting', 'register');
  }

  async transfer(): Promise<{ status: string }> {
    throw unsupported('dinahosting', 'transfer');
  }

  async renew(domain: string, years: number): Promise<{ expiresAt: string | null }> {
    this.assertWrite('renew');
    await this.api.call('Billing_Renew_Domain', { domain: domain.toLowerCase(), period: years }, dhAny);
    return { expiresAt: null };
  }

  async getNameservers(domain: string): Promise<string[]> {
    const list = await this.api.call('Domain_Dnss_Get', { domain: domain.toLowerCase() }, nsListSchema);
    return list.map(n => n.trim().toLowerCase()).filter(Boolean);
  }

  async setNameservers(domain: string, nameservers: readonly string[]): Promise<void> {
    this.assertWrite('setNameservers');
    await this.api.call('Domain_Dnss_Set', { domain: domain.toLowerCase(), dnss: nameservers.join(',') }, dhAny);
  }

  async setLock(domain: string, locked: boolean): Promise<void> {
    this.assertWrite('setLock');
    await this.api.call(locked ? 'Domain_Status_Lock' : 'Domain_Status_Unlock', { domain: domain.toLowerCase() }, dhAny);
  }

  async getAuthCode(domain: string): Promise<string> {
    return this.api.call('Domain_GetAuthcode', { domain: domain.toLowerCase() }, z.string().min(1));
  }

  async getContacts(domain: string): Promise<Partial<Record<ContactRole, RegistrarContact>>> {
    const data = await this.api.call('Domain_Contacts_GetAll', { domain: domain.toLowerCase() }, z.record(z.unknown()));
    const out: Partial<Record<ContactRole, RegistrarContact>> = {};
    for (const [role, prefix] of Object.entries(ROLE_PREFIX) as [ContactRole, string][]) {
      const c = contactFromDinahosting(prefix, data);
      if (c) out[role] = c;
    }
    return out;
  }

  async updateContacts(domain: string, contacts: Partial<Record<ContactRole, RegistrarContact>>): Promise<void> {
    this.assertWrite('updateContacts');
    // `SetAll` exige todos los contactos: se parte de los actuales y se cambian los pedidos.
    const merged = { ...(await this.getContacts(domain)), ...contacts };
    const values: Record<string, string | null> = {};
    for (const [role, c] of Object.entries(merged) as [ContactRole, RegistrarContact][]) Object.assign(values, contactToDinahosting(ROLE_PREFIX[role], c));
    await this.api.call('Domain_Contacts_SetAll', { domain: domain.toLowerCase(), ...structFields('contacts', values) }, dhAny);
  }

  async setPrivacy(domain: string, enabled: boolean): Promise<void> {
    this.assertWrite('setPrivacy');
    await this.api.call('Domain_WhoisPrivacy_Set', { domain: domain.toLowerCase(), enable: enabled }, dhAny);
  }

  async listDsRecords(): Promise<never> {
    throw unsupported('dinahosting', 'listDsRecords');
  }

  async addDsRecord(): Promise<void> {
    throw unsupported('dinahosting', 'addDsRecord');
  }

  async removeDsRecord(): Promise<void> {
    throw unsupported('dinahosting', 'removeDsRecord');
  }

  async listGlueRecords(domain: string): Promise<GlueRecord[]> {
    const rows = await this.api.call('Domain_NameServer_GetAll', { domain: domain.toLowerCase() }, glueSchema);
    return rows.flatMap(r => {
      const host = [r.name, r.nameserver, r.host].find((v): v is string => typeof v === 'string');
      if (!host) return [];
      const ips = [r.ip, r.ipv4, r.ipv6, r.ips].flat().filter((v): v is string => typeof v === 'string' && v.length > 0);
      return [{ host: host.toLowerCase(), ips }];
    });
  }

  private assertWrite(action: string): void {
    if (!this.writeEnabled) throw writesDisabled('dinahosting', action);
  }
}

export function dinahostingConfigFromEnv(): DinahostingConfig | null {
  const e = env();
  if (!e.DINAHOSTING_USER || !e.DINAHOSTING_PASSWORD) return null;
  return {
    apiUrl: e.DINAHOSTING_API_URL,
    user: e.DINAHOSTING_USER,
    password: e.DINAHOSTING_PASSWORD,
    proxy: registrarProxyFromEnv(),
    onCall: info => log.info('dinahosting.call', { ...info }),
  };
}

export function createDinahostingRegistrar(options: { configured: boolean; writeEnabled: boolean; config?: DinahostingConfig }): RegistrarProvider {
  const config = options.config ?? (options.configured && registrarApiLive() ? dinahostingConfigFromEnv() : null);
  if (!config) {
    return notConfiguredProvider<RegistrarProvider>('dinahosting', { name: 'dinahosting', writeEnabled: options.writeEnabled, capabilities: DINAHOSTING_CAPABILITIES }, options.configured ? 'REGISTRAR_API_LIVE apagado: llamadas reales a dinahosting desactivadas' : 'faltan DINAHOSTING_USER / DINAHOSTING_PASSWORD');
  }
  return new DinahostingRegistrar(config, { writeEnabled: options.writeEnabled });
}
