/**
 * RegistrarProvider: lo que se hace con un dominio EN SU REGISTRADOR (no en WHMCS).
 *
 * Implementaciones:
 *  - `dondominio`: DonDominio (https://dondominio.dev/es/api/docs/api/). Registros y transferencias
 *    NUEVOS van siempre por aquí (decisión del propietario, 2026-12-19). Completo.
 *  - `dinahosting`: API de dinahosting (11 dominios de WHMCS la tienen como registrador).
 *  - `whmcs-registrar`: respaldo con las acciones Domain* de WHMCS cuando el dominio tiene en WHMCS un
 *    módulo de registrador distinto de los anteriores.
 *  - Registrador desconocido (la mayoría hoy): no hay proveedor; el panel lo muestra en solo lectura con
 *    «Abrir ticket» y la explicación (ver `resolveRegistrar` en ./resolve.ts).
 *
 * El dominio llega siempre de un `Domain` de WHMCS que el guarda de propiedad ya ha comprobado.
 * Escrituras detrás de REGISTRAR_WRITE_ENABLED. El código de transferencia (authcode) es un secreto:
 * solo sale de `getAuthCode`, tras volver a pedir la contraseña, y nunca se registra en logs ni auditoría.
 */

export type RegistrarName = 'dondominio' | 'dinahosting' | 'whmcs-registrar';

export type RegistrarCapability =
  | 'info'
  | 'availability'
  | 'register'
  | 'transfer'
  | 'renew'
  | 'nameservers'
  | 'lock'
  | 'authcode'
  | 'contacts'
  | 'privacy'
  | 'dnssec'
  | 'glue';

export interface DomainAvailabilityResult {
  domain: string;
  available: boolean;
  /** Premium o con precio especial: no se vende desde el panel sin revisión. */
  premium: boolean;
  /** Precio de coste del registrador para 1 año, en céntimos (informativo; el precio de venta es el de WHMCS). */
  costCents: number | null;
  reason: string | null;
}

export interface RegistrarDomainInfo {
  domain: string;
  status: string;
  expiresAt: string | null;
  locked: boolean | null;
  privacy: boolean | null;
  autoRenewAtRegistrar: boolean | null;
  nameservers: string[];
  dnssec: boolean | null;
}

export interface RegistrarContact {
  type: 'individual' | 'organization';
  firstName: string;
  lastName: string;
  organization: string | null;
  /** NIF/NIE/CIF (obligatorio para .es). */
  identNumber: string | null;
  email: string;
  phone: string;
  address: string;
  city: string;
  state: string;
  postcode: string;
  country: string;
}

export type ContactRole = 'owner' | 'admin' | 'tech' | 'billing';

export interface DsRecord {
  keyTag: number;
  algorithm: number;
  digestType: number;
  digest: string;
}

export interface GlueRecord {
  host: string;
  ips: string[];
}

export interface RegisterDomainInput {
  domain: string;
  years: number;
  owner: RegistrarContact;
  nameservers: string[];
  privacy?: boolean;
}

export interface TransferDomainInput {
  domain: string;
  authCode: string;
  owner: RegistrarContact;
  nameservers?: string[];
}

export interface RegistrarProvider {
  readonly name: RegistrarName;
  readonly writeEnabled: boolean;
  readonly capabilities: readonly RegistrarCapability[];

  /** ¿Este dominio está en nuestra cuenta de este registrador? (para descubrir el registrador). */
  hasDomain(domain: string): Promise<boolean>;
  checkAvailability(domains: readonly string[]): Promise<DomainAvailabilityResult[]>;
  getInfo(domain: string): Promise<RegistrarDomainInfo>;

  register(input: RegisterDomainInput): Promise<{ expiresAt: string | null }>;
  transfer(input: TransferDomainInput): Promise<{ status: string }>;
  renew(domain: string, years: number): Promise<{ expiresAt: string | null }>;

  getNameservers(domain: string): Promise<string[]>;
  setNameservers(domain: string, nameservers: readonly string[]): Promise<void>;
  setLock(domain: string, locked: boolean): Promise<void>;
  /** Acción sensible: re-autenticación + auditoría (sin el código) en quien la llama. */
  getAuthCode(domain: string): Promise<string>;
  getContacts(domain: string): Promise<Partial<Record<ContactRole, RegistrarContact>>>;
  updateContacts(domain: string, contacts: Partial<Record<ContactRole, RegistrarContact>>): Promise<void>;
  setPrivacy(domain: string, enabled: boolean): Promise<void>;
  listDsRecords(domain: string): Promise<DsRecord[]>;
  addDsRecord(domain: string, record: DsRecord): Promise<void>;
  removeDsRecord(domain: string, record: DsRecord): Promise<void>;
  listGlueRecords(domain: string): Promise<GlueRecord[]>;
}

// ─── Ampliaciones del área «dominios» (2026-12-19) ──────────────────────────
// Métodos opcionales: los registradores que no los tienen simplemente no los implementan y la ficha
// muestra la explicación o el ticket.

export interface TransferCheckResult {
  domain: string;
  /** ¿Se puede pedir la transferencia ahora? (no bloqueado, más de 60 días desde el registro…). */
  transferable: boolean;
  /** Motivo en texto del registrador cuando no se puede (no se enseña tal cual al cliente). */
  reason: string | null;
  costCents: number | null;
}

// Se añaden a `RegistrarProvider` por fusión de interfaces (solo se amplía, no se cambia lo de arriba).
export interface RegistrarProvider {
  /** Comprobación previa a una transferencia entrante (DonDominio `domain/checkfortransfer`). */
  checkTransfer?(domain: string): Promise<TransferCheckResult>;
  /** Glue records (servidores DNS propios dentro del dominio). Escritura. */
  addGlueRecord?(domain: string, record: GlueRecord): Promise<void>;
  removeGlueRecord?(domain: string, host: string): Promise<void>;
}
