/**
 * HostingProvider: el interior de los alojamientos (Plesk, varios servidores).
 *
 * Cada alojamiento de WHMCS (módulo `plesk`) es una suscripción en uno de los servidores Plesk de Cloudin.
 * `SubscriptionRef` la identifica: el servidor (id de servidor de WHMCS) y el dominio principal de la
 * suscripción (el `domain` del servicio). Lo construye SIEMPRE el guarda de propiedad a partir del
 * servicio de WHMCS del cliente; nunca llega del navegador.
 *
 * Reglas para quien implemente el cliente real (docs/panel-cliente.md §3.3 y §4):
 *  - REST `/api/v2` primero; XML `agent.php` para lo que REST no tiene (correo, alias, protected-dir);
 *    CLI por `/api/v2/cli/<utilidad>/call` SOLO con las utilidades de `PLESK_CLI_ALLOWLIST` y con
 *    los parámetros como array (`pleskCliCall`), nunca una línea de comandos construida con texto.
 *  - Toda operación se limita a la suscripción de `ref` (y a sus dominios): se comprueba en el
 *    adaptador que el buzón, la base de datos o el usuario FTP pertenece a esa suscripción.
 *  - Escrituras detrás de PLESK_WRITE_ENABLED. Contraseñas nunca en logs ni en respuestas.
 *  - Lo que Plesk no ofrece por API (explorador de ficheros, SSH, cron, phpMyAdmin) NO va aquí: el
 *    panel muestra «Abrir ticket».
 */

export interface SubscriptionRef {
  /** Id de servidor de WHMCS (`serverid` del servicio). Cada servidor tiene su clave de API. */
  serverId: number;
  /** Dominio principal de la suscripción en Plesk (= dominio del servicio en WHMCS). */
  domain: string;
  /** Usuario del sistema de la suscripción (`username` del servicio), si se conoce. */
  systemUser?: string | null;
  /**
   * Nombre del servidor según WHMCS (`serverhostname`). Respaldo para encontrar el servidor en
   * PLESK_SERVERS si su id no está (área webcloud, 2026-12-19).
   */
  serverHostname?: string | null;
}

export interface HostingOverview {
  domain: string;
  status: 'active' | 'suspended' | 'disabled' | 'unknown';
  planName: string | null;
  serverHostname: string;
  ipAddresses: string[];
  phpVersion: string | null;
  phpHandler: string | null;
  databaseServer: string | null;
  sslEnabled: boolean;
  sslCertificate: { issuer: string | null; expiresAt: string | null } | null;
  forceHttps: boolean;
  diskUsedMb: number | null;
  diskLimitMb: number | null;
  trafficUsedMb: number | null;
  trafficLimitMb: number | null;
  webmailUrl: string | null;
}

export interface Mailbox {
  address: string;
  quotaMb: number | null;
  usedMb: number | null;
  enabled: boolean;
  aliases: string[];
  forwarding: { enabled: boolean; addresses: string[]; keepCopy: boolean };
  autoresponder: { enabled: boolean; subject: string | null; text: string | null; endDate: string | null };
  antispam: boolean;
}

export interface NewMailboxInput {
  localPart: string;
  domain: string;
  password: string;
  quotaMb?: number;
}

export interface MailboxUpdate {
  password?: string;
  quotaMb?: number | null;
  enabled?: boolean;
  aliases?: string[];
  forwarding?: { enabled: boolean; addresses: string[]; keepCopy: boolean };
  autoresponder?: { enabled: boolean; subject?: string; text?: string; endDate?: string | null };
  antispam?: boolean;
}

export interface FtpUser {
  login: string;
  home: string;
  quotaMb: number | null;
}

export interface Database {
  id: number;
  name: string;
  type: 'mysql' | 'postgresql';
  server: string;
  sizeMb: number | null;
  users: string[];
}

export interface DatabaseUser {
  id: number;
  login: string;
  databaseId: number;
}

export interface Subdomain {
  name: string;
  documentRoot: string;
}

export interface SiteAlias {
  name: string;
  web: boolean;
  mail: boolean;
}

export interface WordPressInstance {
  id: number;
  url: string;
  path: string;
  version: string;
  updateAvailable: boolean;
  pluginsWithUpdates: number;
  themesWithUpdates: number;
}

export interface Backup {
  id: string;
  createdAt: string;
  sizeMb: number | null;
  kind: 'scheduled' | 'manual';
  status: 'ok' | 'running' | 'failed';
}

export interface PhpSettings {
  version: string;
  available: string[];
  memoryLimit: string | null;
  maxExecutionTime: number | null;
  uploadMaxFilesize: string | null;
  postMaxSize: string | null;
}

export interface ProtectedDirectory {
  path: string;
  realm: string;
  users: string[];
}

/** Consumo del alojamiento (pestaña «Consumo»). Área webcloud, 2026-12-19. */
export interface HostingUsage {
  diskUsedMb: number | null;
  diskLimitMb: number | null;
  trafficUsedMb: number | null;
  trafficLimitMb: number | null;
  /** Desglose del disco por tipo de contenido. */
  breakdown: { key: 'web' | 'mail' | 'databases' | 'logs' | 'backups' | 'other'; usedMb: number }[];
  /** Recursos contados con su límite del plan (null = ilimitado o desconocido). */
  resources: { key: 'mailboxes' | 'databases' | 'ftp' | 'subdomains' | 'aliases'; used: number | null; limit: number | null }[];
}

export type HostingCapability =
  | 'mail'
  | 'ftp'
  | 'databases'
  | 'domains'
  | 'wordpress'
  | 'backups'
  | 'php'
  | 'ssl'
  | 'protected-dirs'
  | 'usage';

export interface HostingProvider {
  readonly name: 'plesk' | 'mock';
  readonly writeEnabled: boolean;
  /** Qué secciones están disponibles en ese servidor (extensiones instaladas, versión…). */
  capabilities(ref: SubscriptionRef): Promise<HostingCapability[]>;

  overview(ref: SubscriptionRef): Promise<HostingOverview>;

  // correo
  listMailboxes(ref: SubscriptionRef): Promise<Mailbox[]>;
  createMailbox(ref: SubscriptionRef, input: NewMailboxInput): Promise<void>;
  updateMailbox(ref: SubscriptionRef, address: string, update: MailboxUpdate): Promise<void>;
  deleteMailbox(ref: SubscriptionRef, address: string): Promise<void>;

  // FTP
  listFtpUsers(ref: SubscriptionRef): Promise<FtpUser[]>;
  createFtpUser(ref: SubscriptionRef, input: { login: string; password: string; home: string; quotaMb?: number }): Promise<void>;
  updateFtpUser(ref: SubscriptionRef, login: string, input: { password?: string; home?: string; quotaMb?: number | null }): Promise<void>;
  deleteFtpUser(ref: SubscriptionRef, login: string): Promise<void>;

  // bases de datos
  listDatabases(ref: SubscriptionRef): Promise<Database[]>;
  createDatabase(ref: SubscriptionRef, input: { name: string; type: 'mysql' | 'postgresql' }): Promise<{ id: number }>;
  deleteDatabase(ref: SubscriptionRef, databaseId: number): Promise<void>;
  listDatabaseUsers(ref: SubscriptionRef): Promise<DatabaseUser[]>;
  createDatabaseUser(ref: SubscriptionRef, input: { databaseId: number; login: string; password: string }): Promise<{ id: number }>;
  updateDatabaseUserPassword(ref: SubscriptionRef, userId: number, password: string): Promise<void>;
  deleteDatabaseUser(ref: SubscriptionRef, userId: number): Promise<void>;

  // dominios del alojamiento
  listSubdomains(ref: SubscriptionRef): Promise<Subdomain[]>;
  createSubdomain(ref: SubscriptionRef, input: { name: string; documentRoot?: string }): Promise<void>;
  deleteSubdomain(ref: SubscriptionRef, name: string): Promise<void>;
  listSiteAliases(ref: SubscriptionRef): Promise<SiteAlias[]>;
  createSiteAlias(ref: SubscriptionRef, input: { name: string; web?: boolean; mail?: boolean }): Promise<void>;
  deleteSiteAlias(ref: SubscriptionRef, name: string): Promise<void>;

  // aplicaciones (WP Toolkit)
  listWordPress(ref: SubscriptionRef): Promise<WordPressInstance[]>;
  installWordPress(ref: SubscriptionRef, input: { path: string; title: string; adminUser: string; adminEmail: string; adminPassword: string; language?: string }): Promise<{ id: number }>;
  updateWordPress(ref: SubscriptionRef, instanceId: number): Promise<void>;

  // copias de seguridad
  listBackups(ref: SubscriptionRef): Promise<Backup[]>;
  createBackup(ref: SubscriptionRef): Promise<{ id: string }>;
  restoreBackup(ref: SubscriptionRef, backupId: string): Promise<void>;

  // servidor y PHP
  getPhpSettings(ref: SubscriptionRef): Promise<PhpSettings>;
  updatePhpSettings(ref: SubscriptionRef, input: Partial<Omit<PhpSettings, 'available'>>): Promise<void>;
  setForceHttps(ref: SubscriptionRef, enabled: boolean): Promise<void>;

  // seguridad
  issueLetsEncrypt(ref: SubscriptionRef, input: { domains: string[]; email: string; includeWww: boolean }): Promise<void>;
  listProtectedDirectories(ref: SubscriptionRef): Promise<ProtectedDirectory[]>;
  createProtectedDirectory(ref: SubscriptionRef, input: { path: string; realm: string; user: string; password: string }): Promise<void>;
  deleteProtectedDirectory(ref: SubscriptionRef, path: string): Promise<void>;

  // consumo (área webcloud, 2026-12-19)
  usage(ref: SubscriptionRef): Promise<HostingUsage>;
}
