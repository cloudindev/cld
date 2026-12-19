import { ProviderError, unsupported } from '../errors';
import type { Billing, Domain, DomainWhoisContact, DomainWhoisInfo } from '../billing/types';
import type { ContactRole, RegistrarCapability, RegistrarContact, RegistrarProvider } from './types';

/**
 * Registrador «módulo de WHMCS»: respaldo para dominios cuyo registrador en WHMCS no es DonDominio ni
 * dinahosting. Usa las acciones Domain* de WHMCS (que llaman al módulo del registrador). Va ligado a UN
 * dominio ya comprobado por el guarda: cualquier otro nombre responde `not_found`.
 *
 * Las escrituras dependen de WHMCS_WRITE_ENABLED (son escrituras en WHMCS) y además de
 * REGISTRAR_WRITE_ENABLED (`writeEnabled`), que se comprueba aquí.
 */
export const WHMCS_MODULE_CAPABILITIES: readonly RegistrarCapability[] = ['info', 'availability', 'renew', 'nameservers', 'lock', 'authcode', 'contacts', 'privacy'];

const ROLE_MAP: Record<ContactRole, keyof DomainWhoisInfo> = { owner: 'Registrant', admin: 'Admin', tech: 'Tech', billing: 'Billing' };

export function createWhmcsModuleRegistrar(billing: Billing, domain: Domain, options: { writeEnabled: boolean }): RegistrarProvider {
  const own = (name: string) => {
    if (name.toLowerCase() !== domain.domain) {
      throw new ProviderError('dominio ajeno a este registrador', { provider: 'whmcs-registrar', action: 'bind', kind: 'not_found' });
    }
  };
  const write = (action: string) => {
    if (!options.writeEnabled) throw new ProviderError('escrituras de registrador desactivadas', { provider: 'whmcs-registrar', action, kind: 'writes_disabled' });
  };
  return {
    name: 'whmcs-registrar',
    writeEnabled: options.writeEnabled,
    capabilities: WHMCS_MODULE_CAPABILITIES,
    async hasDomain(name) {
      return name.toLowerCase() === domain.domain;
    },
    async checkAvailability(domains) {
      const out = [];
      for (const d of domains) {
        const r = await billing.checkDomainAvailability(d);
        out.push({ domain: r.domain, available: r.status === 'available', premium: false, costCents: null, reason: r.status === 'unknown' ? 'No se ha podido consultar' : null });
      }
      return out;
    },
    async getInfo(name) {
      own(name);
      const [nameservers, locked] = await Promise.all([billing.getDomainNameservers(domain.domainId), billing.getDomainLock(domain.domainId)]);
      return {
        domain: domain.domain,
        status: domain.status,
        expiresAt: domain.expiryDate,
        locked,
        privacy: domain.idProtection,
        autoRenewAtRegistrar: null,
        nameservers,
        dnssec: null,
      };
    },
    async register() {
      throw unsupported('whmcs-registrar', 'register');
    },
    async transfer() {
      throw unsupported('whmcs-registrar', 'transfer');
    },
    async renew(name, years) {
      own(name);
      write('renew');
      await billing.renewDomain(domain.domainId, years);
      return { expiresAt: null };
    },
    async getNameservers(name) {
      own(name);
      return billing.getDomainNameservers(domain.domainId);
    },
    async setNameservers(name, nameservers) {
      own(name);
      write('setNameservers');
      await billing.updateDomainNameservers(domain.domainId, [...nameservers]);
    },
    async setLock(name, locked) {
      own(name);
      write('setLock');
      await billing.setDomainLock(domain.domainId, locked);
    },
    async getAuthCode(name) {
      own(name);
      write('getAuthCode');
      const { eppCode } = await billing.requestDomainEpp(domain.domainId);
      if (!eppCode) throw new ProviderError('el registrador envía el código por email', { provider: 'whmcs-registrar', action: 'getAuthCode', kind: 'api_error' });
      return eppCode;
    },
    async getContacts(name) {
      own(name);
      const info = await billing.getDomainWhois(domain.domainId);
      const out: Partial<Record<ContactRole, RegistrarContact>> = {};
      for (const [role, key] of Object.entries(ROLE_MAP) as [ContactRole, keyof DomainWhoisInfo][]) {
        const c = info[key];
        if (c) out[role] = fromWhois(c);
      }
      return out;
    },
    async updateContacts(name, contacts) {
      own(name);
      write('updateContacts');
      const info: DomainWhoisInfo = {};
      for (const [role, c] of Object.entries(contacts) as [ContactRole, RegistrarContact][]) info[ROLE_MAP[role]] = toWhois(c);
      await billing.updateDomainWhois(domain.domainId, info);
    },
    async setPrivacy(name, enabled) {
      own(name);
      write('setPrivacy');
      await billing.setDomainIdProtection(domain.domainId, enabled);
    },
    async listDsRecords() {
      throw unsupported('whmcs-registrar', 'listDsRecords');
    },
    async addDsRecord() {
      throw unsupported('whmcs-registrar', 'addDsRecord');
    },
    async removeDsRecord() {
      throw unsupported('whmcs-registrar', 'removeDsRecord');
    },
    async listGlueRecords() {
      throw unsupported('whmcs-registrar', 'listGlueRecords');
    },
  };
}

function fromWhois(c: DomainWhoisContact): RegistrarContact {
  return {
    type: c.companyName ? 'organization' : 'individual',
    firstName: c.firstName,
    lastName: c.lastName,
    organization: c.companyName,
    identNumber: null,
    email: c.email,
    phone: c.phoneNumber,
    address: [c.address1, c.address2].filter(Boolean).join(', '),
    city: c.city,
    state: c.state,
    postcode: c.postcode,
    country: c.country,
  };
}

function toWhois(c: RegistrarContact): DomainWhoisContact {
  return {
    firstName: c.firstName,
    lastName: c.lastName,
    companyName: c.organization,
    email: c.email,
    address1: c.address,
    address2: null,
    city: c.city,
    state: c.state,
    postcode: c.postcode,
    country: c.country,
    phoneNumber: c.phone,
  };
}
