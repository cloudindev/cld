import { env } from '../../env';
import { log } from '../../log';
import { ProviderError, isProviderError, writesDisabled } from '../errors';
import { notConfiguredProvider } from '../stub';
import {
  ddAuthcodeSchema,
  ddCheckSchema,
  ddCheckTransferSchema,
  ddContactsSchema,
  ddDnssecSchema,
  ddEmpty,
  ddGlueSchema,
  ddNameserversSchema,
  ddOperationSchema,
  ddStatusSchema,
  DonDominioApi,
  type DonDominioConfig,
} from './dondominio-api';
import { registrarApiLive, registrarProxyFromEnv, type FormFields } from './form-transport';
import type {
  ContactRole,
  DomainAvailabilityResult,
  DsRecord,
  GlueRecord,
  RegisterDomainInput,
  RegistrarCapability,
  RegistrarContact,
  RegistrarDomainInfo,
  RegistrarProvider,
  TransferCheckResult,
  TransferDomainInput,
} from './types';

/**
 * Cliente real de DonDominio (https://dondominio.dev/es/api/docs/api/, Simple-POST v1.0.27).
 * Registros y transferencias NUEVOS van siempre por aquí (decisión del propietario, 2026-12-19).
 *
 * ESTADO: completo y probado contra respuestas simuladas copiadas de la documentación
 * (dondominio.test.ts). No hay credenciales de Cloudin todavía: sin DONDOMINIO_API_USER /
 * DONDOMINIO_API_PASSWORD el registro de proveedores devuelve un «no configurado».
 *
 * Correspondencia con la API:
 *  - hasDomain / getInfo → `domain/getinfo` (infoType status) + `domain/getnameservers` + `domain/getdnssec`
 *  - checkAvailability → `domain/check` (uno a uno: la API castiga el uso masivo) · checkTransfer → `domain/checkfortransfer`
 *  - register → `domain/create` · transfer → `domain/transfer` · renew → `domain/renew` (con `curExpDate`)
 *  - setNameservers → `domain/updatenameservers` · setLock → `domain/update` (updateType transferBlock)
 *  - setPrivacy → `domain/update` (whoisPrivacy) · getAuthCode → `domain/getauthcode`
 *  - getContacts → `domain/getinfo` (contact) · updateContacts → `domain/updatecontacts`
 *  - DNSSEC → `domain/getdnssec`, `domain/dnsseccreate`, `domain/dnssecdelete`
 *  - glue → `domain/getgluerecords`, `domain/gluerecordcreate`, `domain/gluerecorddelete`
 * Escrituras detrás de REGISTRAR_WRITE_ENABLED. El authcode nunca se registra.
 */
export const DONDOMINIO_CAPABILITIES: readonly RegistrarCapability[] = [
  'info', 'availability', 'register', 'transfer', 'renew', 'nameservers', 'lock', 'authcode', 'contacts', 'privacy', 'dnssec', 'glue',
];

/** Consultas `domain/check` simultáneas: DonDominio admite 3 conexiones por IP; dejamos una libre. */
const CHECK_CONCURRENCY = 2;
/** Cuánto se guarda una respuesta de disponibilidad. */
const CHECK_CACHE_MS = 10 * 60_000;
const CHECK_CACHE_MAX = 2_000;
const CHECK_RETRY_DELAY_MS = 1_500;
const checkCache = new Map<string, { at: number; result: DomainAvailabilityResult }>();

function rememberCheck(domain: string, result: DomainAvailabilityResult): void {
  if (checkCache.size >= CHECK_CACHE_MAX) {
    const oldest = checkCache.keys().next().value;
    if (oldest !== undefined) checkCache.delete(oldest);
  }
  checkCache.set(domain, { at: Date.now(), result });
}

/** Solo para pruebas. */
export function clearDonDominioCheckCache(): void {
  checkCache.clear();
}

/** Frenado (429), red, tiempo agotado o error del servidor: vale la pena un reintento. */
function isTransient(error: unknown): boolean {
  if (!isProviderError(error)) return false;
  return error.httpStatus === 429 || error.kind === 'network' || error.kind === 'timeout' || error.kind === 'server_error';
}
/** Como mucho se consultan estos dominios por llamada a `checkAvailability` (política de uso de DonDominio). */
export const MAX_CHECKS_PER_CALL = 12;

const ROLE_FIELD = { owner: 'contactOwner', admin: 'contactAdmin', tech: 'contactTech', billing: 'contactBilling' } as const;

/** Estado de DonDominio → estado normalizado del panel (`active`, `expired`, `pending`, `pending-transfer`…). */
export function normaliseDonDominioStatus(status: string): string {
  const s = status.trim().toLowerCase();
  if (s === 'active' || s === 'renewed') return 'active';
  if (s.startsWith('expired-redemption')) return 'redemption';
  if (s.startsWith('expired')) return 'expired';
  if (s.startsWith('register-cancel') || s.startsWith('transfer-cancel')) return 'cancelled';
  if (s.startsWith('register')) return 'pending';
  if (s.startsWith('transfer')) return 'pending-transfer';
  return s || 'unknown';
}

/** Campos `<rol>Contact…` de DonDominio para un contacto. */
export function contactFields(role: ContactRole, c: RegistrarContact): FormFields {
  const p = `${role}Contact`;
  return {
    [`${p}Type`]: c.type,
    [`${p}FirstName`]: c.firstName,
    [`${p}LastName`]: c.lastName,
    [`${p}OrgName`]: c.type === 'organization' ? (c.organization ?? '') : undefined,
    [`${p}IdentNumber`]: c.identNumber ?? undefined,
    [`${p}Email`]: c.email,
    [`${p}Phone`]: c.phone,
    [`${p}Address`]: c.address,
    [`${p}PostalCode`]: c.postcode,
    [`${p}City`]: c.city,
    [`${p}State`]: c.state,
    [`${p}Country`]: c.country.toUpperCase(),
  };
}

function toCents(price: number | null | undefined): number | null {
  return typeof price === 'number' && Number.isFinite(price) ? Math.round(price * 100) : null;
}

function day(value: string | null | undefined): string | null {
  return value ? value.slice(0, 10) : null;
}

export class DonDominioRegistrar implements RegistrarProvider {
  readonly name = 'dondominio' as const;
  readonly capabilities = DONDOMINIO_CAPABILITIES;
  readonly writeEnabled: boolean;
  private readonly api: DonDominioApi;

  constructor(config: DonDominioConfig, options: { writeEnabled: boolean }) {
    this.api = new DonDominioApi(config);
    this.writeEnabled = options.writeEnabled;
  }

  async hasDomain(domain: string): Promise<boolean> {
    try {
      await this.api.call('domain/getinfo', { domain: domain.toLowerCase(), infoType: 'status' }, ddStatusSchema);
      return true;
    } catch (error) {
      if (isProviderError(error) && error.kind === 'not_found') return false;
      throw error;
    }
  }

  async checkAvailability(domains: readonly string[]): Promise<DomainAvailabilityResult[]> {
    // Política de uso de DonDominio: máximo 3 conexiones simultáneas por IP (todas salen por la IP del
    // reenviador) y nada de consultas masivas. Así que: como mucho CHECK_CONCURRENCY a la vez, respuestas
    // guardadas CHECK_CACHE_MS (la página de dominios se vuelve a pintar con cada «Añadir») y un solo
    // reintento si nos frenan. Un dominio que sigue fallando se omite (la compra lo muestra «sin dato»);
    // si fallan todos se lanza el error para que la búsqueda use el respaldo.
    const list = [...new Set(domains.slice(0, MAX_CHECKS_PER_CALL).map(d => d.toLowerCase()))];
    const out: (DomainAvailabilityResult | null)[] = new Array(list.length).fill(null);
    let lastError: unknown = null;
    let next = 0;
    const worker = async () => {
      while (next < list.length) {
        const i = next++;
        const domain = list[i]!;
        const cached = checkCache.get(domain);
        if (cached && Date.now() - cached.at < CHECK_CACHE_MS) {
          out[i] = cached.result;
          continue;
        }
        try {
          const result = await this.checkOneWithRetry(domain);
          out[i] = result;
          rememberCheck(domain, result);
        } catch (error) {
          lastError = error;
        }
      }
    };
    await Promise.all(Array.from({ length: Math.min(CHECK_CONCURRENCY, list.length) }, worker));
    const done = out.filter((r): r is DomainAvailabilityResult => r !== null);
    if (done.length === 0 && lastError) throw lastError;
    return done;
  }

  private async checkOneWithRetry(domain: string): Promise<DomainAvailabilityResult> {
    try {
      return await this.checkOne(domain);
    } catch (error) {
      if (!isTransient(error)) throw error;
      await new Promise(resolve => setTimeout(resolve, CHECK_RETRY_DELAY_MS));
      return this.checkOne(domain);
    }
  }

  private async checkOne(domain: string): Promise<DomainAvailabilityResult> {
    try {
      const r = await this.api.call('domain/check', { domain }, ddCheckSchema);
      const d = r.domains[0];
      return d
        ? { domain, available: d.available, premium: d.premium, costCents: d.available ? toCents(d.price) : null, reason: d.available ? null : 'Registrado' }
        : { domain, available: false, premium: false, costCents: null, reason: 'Sin respuesta' };
    } catch (error) {
      // TLD no soportado o nombre no válido: se informa de ese dominio y se sigue con los demás.
      if (isProviderError(error) && error.kind === 'api_error') return { domain, available: false, premium: false, costCents: null, reason: 'No se puede registrar' };
      throw error;
    }
  }

  async checkTransfer(domain: string): Promise<TransferCheckResult> {
    const name = domain.toLowerCase();
    const r = await this.api.call('domain/checkfortransfer', { domain: name }, ddCheckTransferSchema);
    const d = r.domains[0];
    if (!d) return { domain: name, transferable: false, reason: 'Sin respuesta', costCents: null };
    const msg = Array.isArray(d.transfermsg) ? d.transfermsg.join(' ') : (d.transfermsg ?? '');
    return { domain: name, transferable: d.transferavail, reason: d.transferavail ? null : msg || 'No transferible', costCents: toCents(d.price) };
  }

  async getInfo(domain: string): Promise<RegistrarDomainInfo> {
    const name = domain.toLowerCase();
    const [status, nameservers, dnssec] = await Promise.all([
      this.api.call('domain/getinfo', { domain: name, infoType: 'status' }, ddStatusSchema),
      this.getNameservers(name),
      // DNSSEC no existe en todos los TLD: si falla, se deja como «sin dato».
      this.listDsRecords(name).catch(() => null),
    ]);
    return {
      domain: name,
      status: normaliseDonDominioStatus(status.status),
      expiresAt: day(status.tsExpir),
      locked: status.transferBlock ?? null,
      privacy: status.whoisPrivacy ?? null,
      autoRenewAtRegistrar: status.renewalMode ? status.renewalMode === 'autorenew' : null,
      nameservers,
      dnssec: dnssec === null ? null : dnssec.length > 0,
    };
  }

  async register(input: RegisterDomainInput): Promise<{ expiresAt: string | null }> {
    this.assertWrite('register');
    const r = await this.api.call('domain/create', {
      domain: input.domain.toLowerCase(),
      period: input.years,
      premium: false,
      nameservers: input.nameservers.length >= 2 ? input.nameservers.join(',') : 'parking',
      ...contactFields('owner', input.owner),
    }, ddOperationSchema);
    if (input.privacy) {
      // El registro ya está hecho: si la privacidad falla se deja constancia y se puede activar después.
      await this.setPrivacy(input.domain, true).catch(error => log.warn('dondominio.privacy_after_create', { kind: isProviderError(error) ? error.kind : 'error' }));
    }
    return { expiresAt: day(r.domains[0]?.tsExpir) };
  }

  async transfer(input: TransferDomainInput): Promise<{ status: string }> {
    this.assertWrite('transfer');
    const r = await this.api.call('domain/transfer', {
      domain: input.domain.toLowerCase(),
      authcode: input.authCode,
      nameservers: input.nameservers && input.nameservers.length >= 2 ? input.nameservers.join(',') : 'keepns',
      ...contactFields('owner', input.owner),
    }, ddOperationSchema);
    return { status: normaliseDonDominioStatus(r.domains[0]?.status ?? 'transfer-init') };
  }

  async renew(domain: string, years: number): Promise<{ expiresAt: string | null }> {
    this.assertWrite('renew');
    const name = domain.toLowerCase();
    // La API exige la caducidad actual: así un doble envío no renueva dos veces.
    const status = await this.api.call('domain/getinfo', { domain: name, infoType: 'status' }, ddStatusSchema);
    const current = day(status.tsExpir);
    if (!current) throw new ProviderError('sin fecha de caducidad', { provider: 'dondominio', action: 'renew', kind: 'api_error' });
    const r = await this.api.call('domain/renew', { domain: name, curExpDate: current, period: years }, ddOperationSchema);
    return { expiresAt: day(r.domains[0]?.tsExpir) };
  }

  async getNameservers(domain: string): Promise<string[]> {
    const r = await this.api.call('domain/getnameservers', { domain: domain.toLowerCase() }, ddNameserversSchema);
    return [...r.nameservers].sort((a, b) => (a.order ?? 0) - (b.order ?? 0)).map(n => n.name.toLowerCase());
  }

  async setNameservers(domain: string, nameservers: readonly string[]): Promise<void> {
    this.assertWrite('setNameservers');
    await this.api.call('domain/updatenameservers', { domain: domain.toLowerCase(), nameservers: nameservers.join(',') }, ddEmpty);
  }

  async setLock(domain: string, locked: boolean): Promise<void> {
    this.assertWrite('setLock');
    await this.api.call('domain/update', { domain: domain.toLowerCase(), updateType: 'transferBlock', transferBlock: locked }, ddEmpty);
  }

  async getAuthCode(domain: string): Promise<string> {
    const r = await this.api.call('domain/getauthcode', { domain: domain.toLowerCase() }, ddAuthcodeSchema);
    return r.authcode;
  }

  async getContacts(domain: string): Promise<Partial<Record<ContactRole, RegistrarContact>>> {
    const r = await this.api.call('domain/getinfo', { domain: domain.toLowerCase(), infoType: 'contact' }, ddContactsSchema);
    const out: Partial<Record<ContactRole, RegistrarContact>> = {};
    for (const role of Object.keys(ROLE_FIELD) as ContactRole[]) {
      const c = r[ROLE_FIELD[role]];
      if (!c) continue;
      out[role] = {
        type: c.contactType === 'organization' ? 'organization' : 'individual',
        firstName: c.firstName,
        lastName: c.lastName,
        organization: c.orgName ?? null,
        identNumber: c.identNumber ?? null,
        email: c.email,
        phone: c.phone,
        address: c.address,
        city: c.city,
        state: c.state,
        postcode: c.postalCode,
        country: c.country,
      };
    }
    return out;
  }

  async updateContacts(domain: string, contacts: Partial<Record<ContactRole, RegistrarContact>>): Promise<void> {
    this.assertWrite('updateContacts');
    const fields: FormFields = { domain: domain.toLowerCase() };
    for (const [role, c] of Object.entries(contacts) as [ContactRole, RegistrarContact][]) Object.assign(fields, contactFields(role, c));
    await this.api.call('domain/updatecontacts', fields, ddEmpty);
  }

  async setPrivacy(domain: string, enabled: boolean): Promise<void> {
    this.assertWrite('setPrivacy');
    await this.api.call('domain/update', { domain: domain.toLowerCase(), updateType: 'whoisPrivacy', whoisPrivacy: enabled }, ddEmpty);
  }

  async listDsRecords(domain: string): Promise<DsRecord[]> {
    const r = await this.api.call('domain/getdnssec', { domain: domain.toLowerCase() }, ddDnssecSchema);
    const entries = Array.isArray(r.dnssec) ? r.dnssec : (r.dnssec?.entries ?? []);
    return entries.map(e => ({ keyTag: e.keytag, algorithm: e.algorithm, digestType: e.digesttype, digest: e.digest }));
  }

  async addDsRecord(domain: string, record: DsRecord): Promise<void> {
    this.assertWrite('addDsRecord');
    await this.api.call('domain/dnsseccreate', { domain: domain.toLowerCase(), keytag: record.keyTag, algorithm: record.algorithm, digesttype: record.digestType, digest: record.digest }, ddEmpty);
  }

  async removeDsRecord(domain: string, record: DsRecord): Promise<void> {
    this.assertWrite('removeDsRecord');
    await this.api.call('domain/dnssecdelete', { domain: domain.toLowerCase(), keytag: record.keyTag, algorithm: record.algorithm, digesttype: record.digestType, digest: record.digest }, ddEmpty);
  }

  async listGlueRecords(domain: string): Promise<GlueRecord[]> {
    const r = await this.api.call('domain/getgluerecords', { domain: domain.toLowerCase() }, ddGlueSchema);
    return r.gluerecords.map(g => ({ host: g.name.toLowerCase(), ips: [g.ipv4, g.ipv6].filter((x): x is string => !!x) }));
  }

  async addGlueRecord(domain: string, record: GlueRecord): Promise<void> {
    this.assertWrite('addGlueRecord');
    const ipv4 = record.ips.find(ip => ip.includes('.'));
    const ipv6 = record.ips.find(ip => ip.includes(':'));
    if (!ipv4) throw new ProviderError('el glue record necesita una IPv4', { provider: 'dondominio', action: 'addGlueRecord', kind: 'api_error' });
    await this.api.call('domain/gluerecordcreate', { domain: domain.toLowerCase(), name: record.host, ipv4, ipv6 }, ddEmpty);
  }

  async removeGlueRecord(domain: string, host: string): Promise<void> {
    this.assertWrite('removeGlueRecord');
    await this.api.call('domain/gluerecorddelete', { domain: domain.toLowerCase(), name: host }, ddEmpty);
  }

  private assertWrite(action: string): void {
    if (!this.writeEnabled) throw writesDisabled('dondominio', action);
  }
}

/** Configuración de DonDominio desde el entorno, o null si faltan credenciales. */
export function donDominioConfigFromEnv(): DonDominioConfig | null {
  const e = env();
  if (!e.DONDOMINIO_API_USER || !e.DONDOMINIO_API_PASSWORD) return null;
  return {
    apiUrl: e.DONDOMINIO_API_URL,
    user: e.DONDOMINIO_API_USER,
    password: e.DONDOMINIO_API_PASSWORD,
    proxy: registrarProxyFromEnv(),
    onCall: info => log.info('dondominio.call', { ...info }),
  };
}

export function createDonDominioRegistrar(options: { configured: boolean; writeEnabled: boolean; config?: DonDominioConfig }): RegistrarProvider {
  const config = options.config ?? (options.configured && registrarApiLive() ? donDominioConfigFromEnv() : null);
  if (!config) {
    return notConfiguredProvider<RegistrarProvider>('dondominio', { name: 'dondominio', writeEnabled: options.writeEnabled, capabilities: DONDOMINIO_CAPABILITIES }, options.configured ? 'REGISTRAR_API_LIVE apagado: llamadas reales a DonDominio desactivadas' : 'faltan DONDOMINIO_API_USER / DONDOMINIO_API_PASSWORD');
  }
  return new DonDominioRegistrar(config, { writeEnabled: options.writeEnabled });
}
