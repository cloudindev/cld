import { ProviderError, writesDisabled } from '../errors';
import type {
  Backup,
  Database,
  DatabaseUser,
  FtpUser,
  HostingCapability,
  HostingOverview,
  HostingProvider,
  HostingUsage,
  Mailbox,
  MailboxUpdate,
  NewMailboxInput,
  PhpSettings,
  ProtectedDirectory,
  SiteAlias,
  Subdomain,
  SubscriptionRef,
  WordPressInstance,
} from './types';

/**
 * Plesk simulado: una suscripción por cada alojamiento de la demo (dominio + servidor). Todo en memoria.
 * Rechaza (como `not_found`) cualquier suscripción que no exista, igual que haría el adaptador real.
 */

interface MockSubscription {
  ref: SubscriptionRef;
  overview: HostingOverview;
  mailboxes: Mailbox[];
  ftp: FtpUser[];
  databases: Database[];
  dbUsers: DatabaseUser[];
  subdomains: Subdomain[];
  aliases: SiteAlias[];
  wordpress: WordPressInstance[];
  backups: Backup[];
  php: PhpSettings;
  protectedDirs: ProtectedDirectory[];
}

const PHP_VERSIONS = ['7.4', '8.1', '8.2', '8.3', '8.4'];

function subscription(serverId: number, host: string, domain: string, plan: string, opts: { wp?: boolean; mailboxes?: string[] } = {}): MockSubscription {
  const mailboxes = (opts.mailboxes ?? ['info', 'pedidos']).map(local => ({
    address: `${local}@${domain}`,
    quotaMb: 2048,
    usedMb: local === 'info' ? 812 : 96,
    enabled: true,
    aliases: local === 'info' ? [`hola@${domain}`] : [],
    forwarding: { enabled: false, addresses: [], keepCopy: true },
    autoresponder: { enabled: false, subject: null, text: null, endDate: null },
    antispam: true,
  }));
  return {
    ref: { serverId, domain },
    overview: {
      domain,
      status: 'active',
      planName: plan,
      serverHostname: host,
      ipAddresses: ['192.0.2.' + (10 + serverId)],
      phpVersion: '8.2',
      phpHandler: 'FPM',
      databaseServer: 'MariaDB 10.11',
      sslEnabled: true,
      sslCertificate: { issuer: "Let's Encrypt", expiresAt: new Date(Date.now() + 54 * 86_400_000).toISOString().slice(0, 10) },
      forceHttps: true,
      diskUsedMb: 1840,
      diskLimitMb: 20480,
      trafficUsedMb: 5120,
      trafficLimitMb: null,
      webmailUrl: `https://webmail.${domain}`,
    },
    mailboxes,
    ftp: [{ login: domain.split('.')[0]!.replace(/[^a-z0-9]/g, '').slice(0, 12) + '_ftp', home: '/httpdocs', quotaMb: null }],
    databases: opts.wp ? [{ id: 1, name: 'wp_demo', type: 'mysql', server: 'localhost:3306', sizeMb: 42, users: ['wp_demo_user'] }] : [],
    dbUsers: opts.wp ? [{ id: 1, login: 'wp_demo_user', databaseId: 1 }] : [],
    subdomains: [{ name: `tienda.${domain}`, documentRoot: '/tienda.' + domain }],
    aliases: [],
    wordpress: opts.wp ? [{ id: 1, url: `https://${domain}`, path: '/httpdocs', version: '6.6.2', updateAvailable: true, pluginsWithUpdates: 3, themesWithUpdates: 1 }] : [],
    backups: [
      { id: 'bk-1', createdAt: new Date(Date.now() - 86_400_000).toISOString(), sizeMb: 420, kind: 'scheduled', status: 'ok' },
      { id: 'bk-2', createdAt: new Date(Date.now() - 8 * 86_400_000).toISOString(), sizeMb: 415, kind: 'scheduled', status: 'ok' },
    ],
    php: { version: '8.2', available: PHP_VERSIONS, memoryLimit: '256M', maxExecutionTime: 60, uploadMaxFilesize: '64M', postMaxSize: '64M' },
    protectedDirs: [],
  };
}

export class MockHosting implements HostingProvider {
  readonly name = 'mock' as const;
  readonly writeEnabled: boolean;
  private subs: MockSubscription[];
  private nextId = 100;

  constructor(options: { writeEnabled?: boolean } = {}) {
    this.writeEnabled = options.writeEnabled ?? true;
    this.subs = [
      subscription(3, 's3.cloudinhosting.com', 'panaderia-espiga-demo.es', 'Premium', { wp: true }),
      subscription(2, 's2.cloudinhosting.com', 'blog-espiga-demo.com', 'Starter', { wp: true, mailboxes: ['blog'] }),
      subscription(3, 's3.cloudinhosting.com', 'espiga-demo.net', 'Correo Premium', { mailboxes: ['lucia', 'administracion', 'facturas'] }),
      subscription(1, 's1.cloudinhosting.com', 'taller-otro-demo.es', 'Empresarial'),
    ];
  }

  async capabilities(ref: SubscriptionRef): Promise<HostingCapability[]> {
    this.sub(ref, 'capabilities');
    return ['mail', 'ftp', 'databases', 'domains', 'wordpress', 'backups', 'php', 'ssl', 'protected-dirs', 'usage'];
  }

  async overview(ref: SubscriptionRef): Promise<HostingOverview> {
    return structuredClone(this.sub(ref, 'overview').overview);
  }

  async listMailboxes(ref: SubscriptionRef): Promise<Mailbox[]> {
    return structuredClone(this.sub(ref, 'listMailboxes').mailboxes);
  }

  async createMailbox(ref: SubscriptionRef, input: NewMailboxInput): Promise<void> {
    const s = this.write(ref, 'createMailbox');
    const address = `${input.localPart}@${input.domain}`.toLowerCase();
    if (s.mailboxes.some(m => m.address === address)) throw conflict('createMailbox');
    s.mailboxes.push({ address, quotaMb: input.quotaMb ?? 2048, usedMb: 0, enabled: true, aliases: [], forwarding: { enabled: false, addresses: [], keepCopy: true }, autoresponder: { enabled: false, subject: null, text: null, endDate: null }, antispam: true });
  }

  async updateMailbox(ref: SubscriptionRef, address: string, update: MailboxUpdate): Promise<void> {
    const m = this.find(this.write(ref, 'updateMailbox').mailboxes, x => x.address === address, 'updateMailbox');
    if (update.quotaMb !== undefined) m.quotaMb = update.quotaMb;
    if (update.enabled !== undefined) m.enabled = update.enabled;
    if (update.aliases) m.aliases = [...update.aliases];
    if (update.forwarding) m.forwarding = { ...update.forwarding };
    if (update.autoresponder) m.autoresponder = { enabled: update.autoresponder.enabled, subject: update.autoresponder.subject ?? null, text: update.autoresponder.text ?? null, endDate: update.autoresponder.endDate ?? null };
    if (update.antispam !== undefined) m.antispam = update.antispam;
  }

  async deleteMailbox(ref: SubscriptionRef, address: string): Promise<void> {
    const s = this.write(ref, 'deleteMailbox');
    this.find(s.mailboxes, x => x.address === address, 'deleteMailbox');
    s.mailboxes = s.mailboxes.filter(m => m.address !== address);
  }

  async listFtpUsers(ref: SubscriptionRef): Promise<FtpUser[]> {
    return structuredClone(this.sub(ref, 'listFtpUsers').ftp);
  }

  async createFtpUser(ref: SubscriptionRef, input: { login: string; password: string; home: string; quotaMb?: number }): Promise<void> {
    const s = this.write(ref, 'createFtpUser');
    if (s.ftp.some(f => f.login === input.login)) throw conflict('createFtpUser');
    s.ftp.push({ login: input.login, home: input.home, quotaMb: input.quotaMb ?? null });
  }

  async updateFtpUser(ref: SubscriptionRef, login: string, input: { password?: string; home?: string; quotaMb?: number | null }): Promise<void> {
    const f = this.find(this.write(ref, 'updateFtpUser').ftp, x => x.login === login, 'updateFtpUser');
    if (input.home !== undefined) f.home = input.home;
    if (input.quotaMb !== undefined) f.quotaMb = input.quotaMb;
  }

  async deleteFtpUser(ref: SubscriptionRef, login: string): Promise<void> {
    const s = this.write(ref, 'deleteFtpUser');
    this.find(s.ftp, x => x.login === login, 'deleteFtpUser');
    s.ftp = s.ftp.filter(f => f.login !== login);
  }

  async listDatabases(ref: SubscriptionRef): Promise<Database[]> {
    return structuredClone(this.sub(ref, 'listDatabases').databases);
  }

  async createDatabase(ref: SubscriptionRef, input: { name: string; type: 'mysql' | 'postgresql' }): Promise<{ id: number }> {
    const s = this.write(ref, 'createDatabase');
    if (s.databases.some(d => d.name === input.name)) throw conflict('createDatabase');
    const id = ++this.nextId;
    s.databases.push({ id, name: input.name, type: input.type, server: 'localhost', sizeMb: 0, users: [] });
    return { id };
  }

  async deleteDatabase(ref: SubscriptionRef, databaseId: number): Promise<void> {
    const s = this.write(ref, 'deleteDatabase');
    this.find(s.databases, d => d.id === databaseId, 'deleteDatabase');
    s.databases = s.databases.filter(d => d.id !== databaseId);
    s.dbUsers = s.dbUsers.filter(u => u.databaseId !== databaseId);
  }

  async listDatabaseUsers(ref: SubscriptionRef): Promise<DatabaseUser[]> {
    return structuredClone(this.sub(ref, 'listDatabaseUsers').dbUsers);
  }

  async createDatabaseUser(ref: SubscriptionRef, input: { databaseId: number; login: string; password: string }): Promise<{ id: number }> {
    const s = this.write(ref, 'createDatabaseUser');
    const db = this.find(s.databases, d => d.id === input.databaseId, 'createDatabaseUser');
    const id = ++this.nextId;
    s.dbUsers.push({ id, login: input.login, databaseId: input.databaseId });
    db.users.push(input.login);
    return { id };
  }

  async updateDatabaseUserPassword(ref: SubscriptionRef, userId: number): Promise<void> {
    this.find(this.write(ref, 'updateDatabaseUserPassword').dbUsers, u => u.id === userId, 'updateDatabaseUserPassword');
  }

  async deleteDatabaseUser(ref: SubscriptionRef, userId: number): Promise<void> {
    const s = this.write(ref, 'deleteDatabaseUser');
    const u = this.find(s.dbUsers, x => x.id === userId, 'deleteDatabaseUser');
    s.dbUsers = s.dbUsers.filter(x => x.id !== userId);
    for (const d of s.databases) d.users = d.users.filter(l => l !== u.login);
  }

  async listSubdomains(ref: SubscriptionRef): Promise<Subdomain[]> {
    return structuredClone(this.sub(ref, 'listSubdomains').subdomains);
  }

  async createSubdomain(ref: SubscriptionRef, input: { name: string; documentRoot?: string }): Promise<void> {
    const s = this.write(ref, 'createSubdomain');
    const name = `${input.name}.${ref.domain}`;
    if (s.subdomains.some(d => d.name === name)) throw conflict('createSubdomain');
    s.subdomains.push({ name, documentRoot: input.documentRoot ?? `/${name}` });
  }

  async deleteSubdomain(ref: SubscriptionRef, name: string): Promise<void> {
    const s = this.write(ref, 'deleteSubdomain');
    this.find(s.subdomains, d => d.name === name, 'deleteSubdomain');
    s.subdomains = s.subdomains.filter(d => d.name !== name);
  }

  async listSiteAliases(ref: SubscriptionRef): Promise<SiteAlias[]> {
    return structuredClone(this.sub(ref, 'listSiteAliases').aliases);
  }

  async createSiteAlias(ref: SubscriptionRef, input: { name: string; web?: boolean; mail?: boolean }): Promise<void> {
    const s = this.write(ref, 'createSiteAlias');
    if (s.aliases.some(a => a.name === input.name)) throw conflict('createSiteAlias');
    s.aliases.push({ name: input.name, web: input.web ?? true, mail: input.mail ?? false });
  }

  async deleteSiteAlias(ref: SubscriptionRef, name: string): Promise<void> {
    const s = this.write(ref, 'deleteSiteAlias');
    this.find(s.aliases, a => a.name === name, 'deleteSiteAlias');
    s.aliases = s.aliases.filter(a => a.name !== name);
  }

  async listWordPress(ref: SubscriptionRef): Promise<WordPressInstance[]> {
    return structuredClone(this.sub(ref, 'listWordPress').wordpress);
  }

  async installWordPress(ref: SubscriptionRef, input: { path: string; title: string }): Promise<{ id: number }> {
    const s = this.write(ref, 'installWordPress');
    const id = ++this.nextId;
    s.wordpress.push({ id, url: `https://${ref.domain}${input.path === '/httpdocs' ? '' : input.path.replace('/httpdocs', '')}`, path: input.path, version: '6.7.1', updateAvailable: false, pluginsWithUpdates: 0, themesWithUpdates: 0 });
    return { id };
  }

  async updateWordPress(ref: SubscriptionRef, instanceId: number): Promise<void> {
    const wp = this.find(this.write(ref, 'updateWordPress').wordpress, w => w.id === instanceId, 'updateWordPress');
    Object.assign(wp, { version: '6.7.1', updateAvailable: false, pluginsWithUpdates: 0, themesWithUpdates: 0 });
  }

  async listBackups(ref: SubscriptionRef): Promise<Backup[]> {
    return structuredClone(this.sub(ref, 'listBackups').backups);
  }

  async createBackup(ref: SubscriptionRef): Promise<{ id: string }> {
    const s = this.write(ref, 'createBackup');
    const id = `bk-${++this.nextId}`;
    s.backups.unshift({ id, createdAt: new Date().toISOString(), sizeMb: null, kind: 'manual', status: 'running' });
    return { id };
  }

  async restoreBackup(ref: SubscriptionRef, backupId: string): Promise<void> {
    this.find(this.write(ref, 'restoreBackup').backups, b => b.id === backupId, 'restoreBackup');
  }

  async getPhpSettings(ref: SubscriptionRef): Promise<PhpSettings> {
    return structuredClone(this.sub(ref, 'getPhpSettings').php);
  }

  async updatePhpSettings(ref: SubscriptionRef, input: Partial<Omit<PhpSettings, 'available'>>): Promise<void> {
    const s = this.write(ref, 'updatePhpSettings');
    if (input.version && !s.php.available.includes(input.version)) {
      throw new ProviderError('versión de PHP no disponible', { provider: 'plesk', action: 'updatePhpSettings', kind: 'api_error' });
    }
    Object.assign(s.php, Object.fromEntries(Object.entries(input).filter(([, v]) => v !== undefined)));
    s.overview.phpVersion = s.php.version;
  }

  async setForceHttps(ref: SubscriptionRef, enabled: boolean): Promise<void> {
    this.write(ref, 'setForceHttps').overview.forceHttps = enabled;
  }

  async issueLetsEncrypt(ref: SubscriptionRef): Promise<void> {
    const s = this.write(ref, 'issueLetsEncrypt');
    s.overview.sslEnabled = true;
    s.overview.sslCertificate = { issuer: "Let's Encrypt", expiresAt: new Date(Date.now() + 90 * 86_400_000).toISOString().slice(0, 10) };
  }

  async listProtectedDirectories(ref: SubscriptionRef): Promise<ProtectedDirectory[]> {
    return structuredClone(this.sub(ref, 'listProtectedDirectories').protectedDirs);
  }

  async createProtectedDirectory(ref: SubscriptionRef, input: { path: string; realm: string; user: string }): Promise<void> {
    const s = this.write(ref, 'createProtectedDirectory');
    if (s.protectedDirs.some(p => p.path === input.path)) throw conflict('createProtectedDirectory');
    s.protectedDirs.push({ path: input.path, realm: input.realm, users: [input.user] });
  }

  async deleteProtectedDirectory(ref: SubscriptionRef, path: string): Promise<void> {
    const s = this.write(ref, 'deleteProtectedDirectory');
    this.find(s.protectedDirs, p => p.path === path, 'deleteProtectedDirectory');
    s.protectedDirs = s.protectedDirs.filter(p => p.path !== path);
  }

  // Área webcloud (2026-12-19): consumo con desglose, a partir de los datos de la suscripción simulada.
  async usage(ref: SubscriptionRef): Promise<HostingUsage> {
    const s = this.sub(ref, 'usage');
    const mail = s.mailboxes.reduce((n, m) => n + (m.usedMb ?? 0), 0);
    const dbs = s.databases.reduce((n, d) => n + (d.sizeMb ?? 0), 0);
    const used = s.overview.diskUsedMb ?? 0;
    const logs = Math.round(used * 0.04);
    const backups = Math.round(used * 0.1);
    return {
      diskUsedMb: s.overview.diskUsedMb,
      diskLimitMb: s.overview.diskLimitMb,
      trafficUsedMb: s.overview.trafficUsedMb,
      trafficLimitMb: s.overview.trafficLimitMb,
      breakdown: [
        { key: 'web', usedMb: Math.max(0, used - mail - dbs - logs - backups) },
        { key: 'mail', usedMb: mail },
        { key: 'databases', usedMb: dbs },
        { key: 'logs', usedMb: logs },
        { key: 'backups', usedMb: backups },
        { key: 'other', usedMb: 0 },
      ],
      resources: [
        { key: 'mailboxes', used: s.mailboxes.length, limit: s.overview.planName === 'Starter' ? 5 : 50 },
        { key: 'databases', used: s.databases.length, limit: s.overview.planName === 'Starter' ? 2 : null },
        { key: 'ftp', used: s.ftp.length, limit: 10 },
        { key: 'subdomains', used: s.subdomains.length, limit: null },
        { key: 'aliases', used: s.aliases.length, limit: null },
      ],
    };
  }

  private sub(ref: SubscriptionRef, action: string): MockSubscription {
    const s = this.subs.find(x => x.ref.serverId === ref.serverId && x.ref.domain === ref.domain.toLowerCase());
    if (!s) throw new ProviderError('suscripción no encontrada', { provider: 'plesk', action, kind: 'not_found' });
    return s;
  }

  private write(ref: SubscriptionRef, action: string): MockSubscription {
    if (!this.writeEnabled) throw writesDisabled('plesk', action);
    return this.sub(ref, action);
  }

  private find<T>(list: T[], predicate: (item: T) => boolean, action: string): T {
    const item = list.find(predicate);
    if (!item) throw new ProviderError('elemento no encontrado', { provider: 'plesk', action, kind: 'not_found' });
    return item;
  }
}

function conflict(action: string): ProviderError {
  return new ProviderError('ya existe', { provider: 'plesk', action, kind: 'api_error' });
}
