import { z } from 'zod';
import { notConfigured, ProviderError, unsupported, writesDisabled } from '../errors';
import { findPleskServer, type PleskServer } from './plesk-config';
import { PleskTransport, xmlOk, type PleskLogger } from './plesk-transport';
import { allAt, at, boolText, child, childrenNamed, numText, packet, properties, textAt, xml, type XmlNode } from './plesk-xml';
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
 * Cliente real de Plesk Obsidian (varios servidores), escrito con la documentación oficial:
 *  - REST /api/v2: `domains`, `ftpusers`, `databases`, `dbusers`, `dbservers`, `extensions`, `cli`.
 *  - XML agent.php: `webspace` (datos, límites, consumo, hosting, PHP), `mail`, `subdomain`,
 *    `site-alias`, `protected-dir`, `php-handler`, `backup-manager`.
 *  - CLI por REST (lista blanca): `extension --exec wp-toolkit|letsencrypt`, `spamassassin`, `pleskbackup`.
 *
 * AISLAMIENTO (docs/panel-cliente.md §3.3). La clave es de administrador, así que este adaptador se limita
 * a la suscripción de `ref` en cada llamada:
 *  1. el servidor sale del `serverId` (o el nombre) del servicio de WHMCS, nunca del navegador;
 *  2. la suscripción se busca por su dominio y, si WHMCS sabe el usuario del sistema, se exige que sea
 *     el mismo (si no, `not_found`: es un error de correspondencia, no se toca nada);
 *  3. todo buzón, usuario FTP, base de datos, usuario de BD, subdominio, alias, directorio protegido o
 *     instancia de WordPress se busca primero ENTRE LOS DE ESA SUSCRIPCIÓN; si no está, `not_found` sin
 *     llegar a escribir (los ids de Plesk son de todo el servidor).
 * Escrituras: solo con PLESK_WRITE_ENABLED (si no, `writes_disabled` sin llamar). Ninguna contraseña
 * se registra ni se devuelve.
 */

export interface PleskHostingOptions {
  servers: PleskServer[];
  writeEnabled: boolean;
  fetchImpl?: typeof fetch;
  logger?: PleskLogger;
  /** Para pruebas. */
  now?: () => number;
}

interface PleskSubscription {
  /** Id de la suscripción (= id de su sitio principal, el `site-id` de la API XML). */
  id: number;
  name: string;
  status: HostingOverview['status'];
  ftpLogin: string | null;
  hosting: Map<string, string>;
  ips: string[];
}

const MB = 1024 * 1024;
const SUB_TTL_MS = 60_000;
const CAPS_TTL_MS = 10 * 60_000;
const BACKUP_TIMEOUT_MS = 120_000;
const LETSENCRYPT_TIMEOUT_MS = 120_000;

function toMb(bytes: number | null): number | null {
  if (bytes === null || bytes < 0) return null;
  return Math.round((bytes / MB) * 10) / 10;
}

function limitMb(bytes: number | null): number | null {
  if (bytes === null || bytes <= 0) return null; // -1 = ilimitado
  return Math.round(bytes / MB);
}

function bytesFromMb(mb: number | null | undefined): number {
  return mb === null || mb === undefined ? -1 : Math.round(mb * MB);
}

/** `plesk-php82-fpm` → `8.2`. */
export function phpVersionOfHandler(id: string | null | undefined): string | null {
  const m = /php-?(\d)\.?(\d{1,2})/i.exec(id ?? '');
  return m ? `${m[1]}.${m[2]}` : null;
}

function handlerFlavour(id: string | null | undefined): string {
  const m = /-(fpm|fastcgi|cgi|module)(?:-|$)/i.exec(id ?? '');
  return m ? m[1]!.toLowerCase() : 'fpm';
}

function statusOf(code: number | null): HostingOverview['status'] {
  if (code === 0) return 'active';
  if (code === 16 || code === 256) return 'suspended';
  if (code === null) return 'unknown';
  return 'disabled';
}

// ─── esquemas REST (solo lo que se usa; el resto se descarta) ───────────────

const ftpRow = z.object({ name: z.string(), home: z.string().default('/'), quota: z.coerce.number().nullable().optional() }).passthrough();
const dbRow = z.object({ id: z.coerce.number(), name: z.string(), type: z.string(), server_id: z.coerce.number().nullable().optional() }).passthrough();
const dbUserRow = z.object({ id: z.coerce.number(), login: z.string(), database_id: z.coerce.number().nullable().optional() }).passthrough();
const dbServerRow = z.object({ id: z.coerce.number(), host: z.string(), port: z.coerce.number().nullable().optional(), type: z.string(), default: z.boolean().optional() }).passthrough();
const extensionRow = z.object({ id: z.string(), active: z.boolean().optional() }).passthrough();
const createdId = z.object({ id: z.coerce.number() }).passthrough();
const anyJson = z.unknown();

const wpRow = z
  .object({
    id: z.coerce.number(),
    siteUrl: z.string().optional(),
    url: z.string().optional(),
    path: z.string().optional(),
    installationPath: z.string().optional(),
    version: z.string().optional(),
    updateAvailable: z.boolean().optional(),
    availableUpdate: z.union([z.string(), z.boolean(), z.null()]).optional(),
    pluginsWithUpdates: z.coerce.number().optional(),
    themesWithUpdates: z.coerce.number().optional(),
  })
  .passthrough();

export class PleskHosting implements HostingProvider {
  readonly name = 'plesk' as const;
  readonly writeEnabled: boolean;
  private readonly servers: PleskServer[];
  private readonly fetchImpl?: typeof fetch;
  private readonly logger?: PleskLogger;
  private readonly now: () => number;
  private readonly transports = new Map<number, PleskTransport>();
  private readonly subCache = new Map<string, { at: number; value: PleskSubscription }>();
  private readonly capsCache = new Map<number, { at: number; value: HostingCapability[] }>();

  constructor(options: PleskHostingOptions) {
    this.servers = options.servers;
    this.writeEnabled = options.writeEnabled;
    this.fetchImpl = options.fetchImpl;
    this.logger = options.logger;
    this.now = options.now ?? Date.now;
  }

  // ─── servidor y suscripción ───────────────────────────────────────────────

  private transport(ref: SubscriptionRef, action: string): PleskTransport {
    const server = findPleskServer(this.servers, ref.serverId, ref.serverHostname);
    if (!server) throw notConfigured('plesk', action, 'servidor sin clave en PLESK_SERVERS');
    let t = this.transports.get(server.id);
    if (!t) {
      t = new PleskTransport({ server, fetchImpl: this.fetchImpl, logger: this.logger });
      this.transports.set(server.id, t);
    }
    return t;
  }

  private assertWrite(action: string): void {
    if (!this.writeEnabled) throw writesDisabled('plesk', action);
  }

  /** Suscripción de `ref` en su servidor (con caché corta). Exige que el usuario del sistema coincida. */
  private async subscription(ref: SubscriptionRef, action: string): Promise<{ t: PleskTransport; sub: PleskSubscription }> {
    const t = this.transport(ref, action);
    const domain = ref.domain.trim().toLowerCase();
    const key = `${t.server.id}|${domain}|${(ref.systemUser ?? '').toLowerCase()}`;
    const cached = this.subCache.get(key);
    if (cached && this.now() - cached.at < SUB_TTL_MS) return { t, sub: cached.value };

    const root = await t.xml(packet(xml('webspace', xml('get', xml('filter', xml('name', domain)), xml('dataset', xml('gen_info'), xml('hosting'))))), { action, operator: 'webspace.get' });
    const result = xmlOk(root, 'webspace', 'get', action)[0];
    const id = numText(textAt(result, 'id'));
    if (!result || id === null) throw new ProviderError('suscripción no encontrada', { provider: 'plesk', action, kind: 'not_found' });
    const gen = at(result, 'data/gen_info');
    const vrt = at(result, 'data/hosting/vrt_hst');
    const hostingProps = properties(vrt);
    const ftpLogin = hostingProps.get('ftp_login') ?? null;
    // El usuario del sistema de la suscripción TIENE que ser el del servicio de WHMCS (si falta alguno de los
    // dos, no se puede asegurar que la suscripción con ese dominio sea la de este cliente).
    if (!ref.systemUser || !ftpLogin || ftpLogin.toLowerCase() !== ref.systemUser.toLowerCase()) {
      this.logger?.warn({ server: t.server.id, event: 'plesk.subscription_mismatch', action });
      throw new ProviderError('la suscripción no corresponde al servicio', { provider: 'plesk', action, kind: 'not_found' });
    }
    const ips = [...childrenNamed(vrt, 'ip_address').map(n => n.text.trim()), textAt(gen, 'dns_ip_address') ?? ''].filter(Boolean);
    const sub: PleskSubscription = {
      id,
      name: textAt(gen, 'name') ?? domain,
      status: statusOf(numText(textAt(gen, 'status'))),
      ftpLogin,
      hosting: hostingProps,
      ips: [...new Set(ips)],
    };
    this.subCache.set(key, { at: this.now(), value: sub });
    return { t, sub };
  }

  private forget(ref: SubscriptionRef): void {
    for (const k of this.subCache.keys()) if (k.includes(`|${ref.domain.toLowerCase()}|`)) this.subCache.delete(k);
  }

  /** `webspace get` con los conjuntos de datos pedidos (por id: nunca por un nombre del navegador). */
  private async webspaceData(t: PleskTransport, sub: PleskSubscription, datasets: string[], action: string): Promise<XmlNode | null> {
    const root = await t.xml(packet(xml('webspace', xml('get', xml('filter', xml('id', sub.id)), xml('dataset', datasets.map(d => xml(d)))))), { action, operator: 'webspace.get' });
    return at(xmlOk(root, 'webspace', 'get', action)[0], 'data');
  }

  // ─── capacidades y resumen ────────────────────────────────────────────────

  async capabilities(ref: SubscriptionRef): Promise<HostingCapability[]> {
    const { t } = await this.subscription(ref, 'capabilities');
    const cached = this.capsCache.get(t.server.id);
    if (cached && this.now() - cached.at < CAPS_TTL_MS) return [...cached.value];
    const caps: HostingCapability[] = ['mail', 'ftp', 'databases', 'domains', 'backups', 'php', 'protected-dirs', 'usage'];
    try {
      const exts = await t.rest('GET', '/extensions', { action: 'capabilities', schema: z.array(extensionRow) });
      const active = new Set(exts.filter(e => e.active !== false).map(e => e.id));
      if (active.has('wp-toolkit')) caps.push('wordpress');
      if (active.has('letsencrypt') || active.has('sslit')) caps.push('ssl');
    } catch {
      // Sin la lista de extensiones se ofrece lo básico.
    }
    this.capsCache.set(t.server.id, { at: this.now(), value: caps });
    return [...caps];
  }

  async overview(ref: SubscriptionRef): Promise<HostingOverview> {
    const { t, sub } = await this.subscription(ref, 'overview');
    const [data, dbServer] = await Promise.all([
      this.webspaceData(t, sub, ['gen_info', 'hosting', 'limits', 'stat'], 'overview'),
      this.defaultDbServer(t, 'mysql', 'overview').catch(() => null),
    ]);
    const hosting = properties(at(data, 'hosting/vrt_hst'));
    const limits = properties(at(data, 'limits'), 'limit');
    const handler = hosting.get('php_handler_id') ?? null;
    const certificate = hosting.get('certificate_name') ?? '';
    const sslOn = boolText(hosting.get('ssl')) && certificate !== '';
    return {
      domain: sub.name,
      status: statusOf(numText(textAt(data, 'gen_info/status'))),
      planName: null,
      serverHostname: t.server.host,
      ipAddresses: sub.ips,
      phpVersion: boolText(hosting.get('php') ?? 'true') ? phpVersionOfHandler(handler) : null,
      phpHandler: handler ? handlerFlavour(handler).toUpperCase() : null,
      databaseServer: dbServer ? (dbServer.type === 'mysql' ? 'MySQL / MariaDB' : 'PostgreSQL') : null,
      sslEnabled: sslOn,
      sslCertificate: sslOn ? { issuer: /let'?s ?encrypt/i.test(certificate) ? "Let's Encrypt" : null, expiresAt: null } : null,
      forceHttps: boolText(hosting.get('ssl-redirect')),
      diskUsedMb: toMb(numText(textAt(data, 'gen_info/real_size'))),
      diskLimitMb: limitMb(numText(limits.get('disk_space') ?? null)),
      trafficUsedMb: toMb(numText(textAt(data, 'stat/traffic'))),
      trafficLimitMb: limitMb(numText(limits.get('max_traffic') ?? null)),
      webmailUrl: `https://webmail.${sub.name}`,
    };
  }

  async usage(ref: SubscriptionRef): Promise<HostingUsage> {
    const { t, sub } = await this.subscription(ref, 'usage');
    const data = await this.webspaceData(t, sub, ['gen_info', 'limits', 'stat', 'disk_usage'], 'usage');
    const limits = properties(at(data, 'limits'), 'limit');
    const du = at(data, 'disk_usage');
    const n = (name: string) => numText(textAt(du, name)) ?? 0;
    const breakdown: HostingUsage['breakdown'] = [
      { key: 'web', usedMb: toMb(n('httpdocs') + n('httpsdocs') + n('subdomains') + n('webapps') + n('anonftp')) ?? 0 },
      { key: 'mail', usedMb: toMb(n('mailboxes') + n('maillists')) ?? 0 },
      { key: 'databases', usedMb: toMb(n('dbases')) ?? 0 },
      { key: 'logs', usedMb: toMb(n('logs')) ?? 0 },
      { key: 'backups', usedMb: toMb(n('domaindumps')) ?? 0 },
      { key: 'other', usedMb: toMb(n('configs') + n('chroot')) ?? 0 },
    ];
    const lim = (name: string) => {
      const v = numText(limits.get(name) ?? null);
      return v === null || v < 0 ? null : v;
    };
    const used = (name: string) => numText(textAt(data, `stat/${name}`));
    return {
      diskUsedMb: toMb(numText(textAt(data, 'gen_info/real_size'))),
      diskLimitMb: limitMb(numText(limits.get('disk_space') ?? null)),
      trafficUsedMb: toMb(used('traffic')),
      trafficLimitMb: limitMb(numText(limits.get('max_traffic') ?? null)),
      breakdown,
      resources: [
        { key: 'mailboxes', used: used('box'), limit: lim('max_box') },
        { key: 'databases', used: used('db'), limit: lim('max_db') },
        { key: 'ftp', used: used('wu'), limit: lim('max_subftp_users') },
        { key: 'subdomains', used: used('subdom'), limit: lim('max_subdom') },
        { key: 'aliases', used: used('dom_aliases'), limit: lim('max_dom_aliases') },
      ],
    };
  }

  // ─── correo (XML `mail`) ──────────────────────────────────────────────────

  async listMailboxes(ref: SubscriptionRef): Promise<Mailbox[]> {
    return this.mailboxRows(ref, 'listMailboxes', true);
  }

  private async mailboxRows(ref: SubscriptionRef, action: string, withAntispam: boolean): Promise<Mailbox[]> {
    const { t, sub } = await this.subscription(ref, action);
    const root = await t.xml(
      packet(xml('mail', xml('get_info', xml('filter', xml('site-id', sub.id)), xml('mailbox'), xml('mailbox-usage'), xml('aliases'), xml('forwarding'), xml('autoresponder')))),
      { action, operator: 'mail.get_info' },
    );
    const names = xmlOk(root, 'mail', 'get_info', action).flatMap(r => childrenNamed(r, 'mailname'));
    const boxes = names.map(m => this.mailboxFrom(m, sub.name)).filter((b): b is Mailbox => b !== null);
    // Antispam: `spamassassin --info <buzón>` (no está en mail.get_info). Si falla, se muestra apagado.
    if (!withAntispam) return boxes;
    await Promise.all(
      boxes.slice(0, 50).map(async b => {
        try {
          const r = await t.cli('spamassassin', ['--info', b.address], { action });
          b.antispam = /status\s*[:=]?\s*(on|true|enabled|yes)/i.test(r.stdout);
        } catch {
          b.antispam = false;
        }
      }),
    );
    return boxes.sort((a, b) => a.address.localeCompare(b.address));
  }

  private mailboxFrom(m: XmlNode, domain: string): Mailbox | null {
    const local = textAt(m, 'name');
    if (!local) return null;
    const mailbox = child(m, 'mailbox');
    const enabled = mailbox ? boolText(textAt(mailbox, 'enabled')) : false;
    const quota = numText(textAt(mailbox, 'quota'));
    const fwd = child(m, 'forwarding');
    const auto = child(m, 'autoresponder');
    return {
      address: `${local}@${domain}`.toLowerCase(),
      quotaMb: limitMb(quota),
      usedMb: toMb(numText(textAt(m, 'mailbox-usage'))),
      enabled,
      aliases: childrenNamed(m, 'alias').map(a => `${a.text.trim()}@${domain}`.toLowerCase()),
      forwarding: { enabled: boolText(textAt(fwd, 'enabled')), addresses: childrenNamed(fwd, 'address').map(a => a.text.trim()).filter(Boolean), keepCopy: enabled },
      autoresponder: { enabled: boolText(textAt(auto, 'enabled')), subject: textAt(auto, 'subject') || null, text: textAt(auto, 'text') || null, endDate: null },
      antispam: false,
    };
  }

  /** Parte local de un buzón de ESTA suscripción, comprobando que existe. */
  private async ownedMailbox(ref: SubscriptionRef, address: string, action: string): Promise<{ local: string; box: Mailbox }> {
    const domain = ref.domain.toLowerCase();
    const a = address.trim().toLowerCase();
    if (!a.endsWith(`@${domain}`)) throw new ProviderError('buzón de otro dominio', { provider: 'plesk', action, kind: 'not_found' });
    const box = (await this.mailboxRows(ref, action, false)).find(b => b.address === a);
    if (!box) throw new ProviderError('buzón no encontrado', { provider: 'plesk', action, kind: 'not_found' });
    return { local: a.slice(0, -(domain.length + 1)), box };
  }

  async createMailbox(ref: SubscriptionRef, input: NewMailboxInput): Promise<void> {
    this.assertWrite('createMailbox');
    if (input.domain.toLowerCase() !== ref.domain.toLowerCase()) throw new ProviderError('dominio ajeno', { provider: 'plesk', action: 'createMailbox', kind: 'not_found' });
    const { t, sub } = await this.subscription(ref, 'createMailbox');
    const root = await t.xml(
      packet(
        xml('mail', xml('create', xml('filter', xml('site-id', sub.id), xml('mailname', xml('name', input.localPart.toLowerCase()), xml('mailbox', xml('enabled', true), xml('quota', bytesFromMb(input.quotaMb))), xml('password', xml('value', input.password), xml('type', 'plain')))))),
      ),
      { action: 'createMailbox', operator: 'mail.create' },
    );
    xmlOk(root, 'mail', 'create', 'createMailbox');
  }

  async updateMailbox(ref: SubscriptionRef, address: string, update: MailboxUpdate): Promise<void> {
    this.assertWrite('updateMailbox');
    const { local, box } = await this.ownedMailbox(ref, address, 'updateMailbox');
    const { t, sub } = await this.subscription(ref, 'updateMailbox');
    const target = (...fields: ReturnType<typeof xml>[]) => xml('filter', xml('site-id', sub.id), xml('mailname', xml('name', local), ...fields));
    // Una operación por concepto: el orden de los elementos de cada una no depende de los demás.
    const ops: ReturnType<typeof xml>[] = [];
    if (update.enabled !== undefined || update.quotaMb !== undefined) {
      ops.push(xml('update', xml('set', target(xml('mailbox', update.enabled === undefined ? null : xml('enabled', update.enabled), update.quotaMb === undefined ? null : xml('quota', bytesFromMb(update.quotaMb)))))));
    }
    if (update.aliases) {
      const domain = ref.domain.toLowerCase();
      const want = new Set(update.aliases.map(a => a.toLowerCase()));
      const have = new Set(box.aliases);
      const toLocal = (a: string) => a.slice(0, -(domain.length + 1));
      for (const a of want) if (!a.endsWith(`@${domain}`)) throw new ProviderError('alias de otro dominio', { provider: 'plesk', action: 'updateMailbox', kind: 'api_error' });
      const add = [...want].filter(a => !have.has(a)).map(toLocal);
      const remove = [...have].filter(a => !want.has(a)).map(toLocal);
      if (add.length) ops.push(xml('update', xml('add', target(...add.map(a => xml('alias', a))))));
      if (remove.length) ops.push(xml('update', xml('remove', target(...remove.map(a => xml('alias', a))))));
    }
    if (update.forwarding) {
      ops.push(xml('update', xml('set', target(xml('forwarding', xml('enabled', update.forwarding.enabled), update.forwarding.addresses.map(a => xml('address', a)))))));
    }
    if (update.autoresponder) {
      const ar = update.autoresponder;
      ops.push(xml('update', xml('set', target(xml('autoresponder', xml('enabled', ar.enabled), ar.subject === undefined ? null : xml('subject', ar.subject), ar.text === undefined ? null : xml('text', ar.text))))));
    }
    if (update.password !== undefined) {
      ops.push(xml('update', xml('set', target(xml('password', xml('value', update.password), xml('type', 'plain'))))));
    }
    if (ops.length > 0) {
      const root = await t.xml(packet(xml('mail', ops)), { action: 'updateMailbox', operator: 'mail.update' });
      const results = root.children.find(c => c.name === 'mail');
      for (const u of childrenNamed(results, 'update')) for (const opNode of u.children) for (const r of childrenNamed(opNode, 'result')) {
        if (textAt(r, 'status') === 'error') throw new ProviderError('plesk xml: error en mail.update', { provider: 'plesk', action: 'updateMailbox', kind: 'api_error' });
      }
    }
    if (update.antispam !== undefined) {
      await t.cli('spamassassin', ['--update', box.address, '-status', update.antispam ? 'true' : 'false'], { action: 'updateMailbox' });
    }
  }

  async deleteMailbox(ref: SubscriptionRef, address: string): Promise<void> {
    this.assertWrite('deleteMailbox');
    const { local } = await this.ownedMailbox(ref, address, 'deleteMailbox');
    const { t, sub } = await this.subscription(ref, 'deleteMailbox');
    const root = await t.xml(packet(xml('mail', xml('remove', xml('filter', xml('site-id', sub.id), xml('name', local))))), { action: 'deleteMailbox', operator: 'mail.remove' });
    xmlOk(root, 'mail', 'remove', 'deleteMailbox');
  }

  // ─── FTP (REST /ftpusers) ─────────────────────────────────────────────────

  async listFtpUsers(ref: SubscriptionRef): Promise<FtpUser[]> {
    const { t, sub } = await this.subscription(ref, 'listFtpUsers');
    const rows = await t.rest('GET', '/ftpusers', { action: 'listFtpUsers', schema: z.array(ftpRow), query: { domain: sub.name } });
    return rows.map(r => ({ login: r.name, home: r.home || '/', quotaMb: limitMb(r.quota ?? null) })).sort((a, b) => a.login.localeCompare(b.login));
  }

  private async ownedFtp(ref: SubscriptionRef, login: string, action: string): Promise<void> {
    if (!(await this.listFtpUsers(ref)).some(f => f.login === login)) throw new ProviderError('usuario FTP no encontrado', { provider: 'plesk', action, kind: 'not_found' });
  }

  async createFtpUser(ref: SubscriptionRef, input: { login: string; password: string; home: string; quotaMb?: number }): Promise<void> {
    this.assertWrite('createFtpUser');
    const { t, sub } = await this.subscription(ref, 'createFtpUser');
    await t.rest('POST', '/ftpusers', {
      action: 'createFtpUser',
      schema: anyJson,
      body: { name: input.login, password: input.password, home: input.home, quota: bytesFromMb(input.quotaMb), permissions: { read: true, write: true }, parent_domain: { name: sub.name } },
    });
  }

  async updateFtpUser(ref: SubscriptionRef, login: string, input: { password?: string; home?: string; quotaMb?: number | null }): Promise<void> {
    this.assertWrite('updateFtpUser');
    await this.ownedFtp(ref, login, 'updateFtpUser');
    const { t } = await this.subscription(ref, 'updateFtpUser');
    const body: Record<string, unknown> = {};
    if (input.password !== undefined) body.password = input.password;
    if (input.home !== undefined) body.home = input.home;
    if (input.quotaMb !== undefined) body.quota = bytesFromMb(input.quotaMb);
    await t.rest('PUT', '/ftpusers/:name', { action: 'updateFtpUser', schema: anyJson, params: { name: login }, body });
  }

  async deleteFtpUser(ref: SubscriptionRef, login: string): Promise<void> {
    this.assertWrite('deleteFtpUser');
    await this.ownedFtp(ref, login, 'deleteFtpUser');
    const { t } = await this.subscription(ref, 'deleteFtpUser');
    await t.rest('DELETE', '/ftpusers/:name', { action: 'deleteFtpUser', schema: anyJson, params: { name: login } });
  }

  // ─── bases de datos (REST /databases, /dbusers, /dbservers) ───────────────

  private async dbServers(t: PleskTransport, action: string) {
    return t.rest('GET', '/dbservers', { action, schema: z.array(dbServerRow) });
  }

  private async defaultDbServer(t: PleskTransport, type: 'mysql' | 'postgresql', action: string) {
    const servers = (await this.dbServers(t, action)).filter(s => s.type === type);
    return servers.find(s => s.default) ?? servers[0] ?? null;
  }

  async listDatabases(ref: SubscriptionRef): Promise<Database[]> {
    const { t, sub } = await this.subscription(ref, 'listDatabases');
    const [rows, servers] = await Promise.all([
      t.rest('GET', '/databases', { action: 'listDatabases', schema: z.array(dbRow), query: { domain: sub.name } }),
      this.dbServers(t, 'listDatabases').catch(() => []),
    ]);
    const users = await Promise.all(rows.map(r => t.rest('GET', '/dbusers', { action: 'listDatabases', schema: z.array(dbUserRow), query: { dbId: r.id } }).catch(() => [])));
    return rows.map((r, i) => {
      const s = servers.find(x => x.id === r.server_id);
      return {
        id: r.id,
        name: r.name,
        type: r.type === 'postgresql' ? 'postgresql' : 'mysql',
        server: s ? `${s.host}${s.port ? `:${s.port}` : ''}` : 'localhost',
        sizeMb: null,
        users: (users[i] ?? []).map(u => u.login),
      } satisfies Database;
    });
  }

  private async ownedDatabase(ref: SubscriptionRef, databaseId: number, action: string): Promise<void> {
    const { t, sub } = await this.subscription(ref, action);
    const rows = await t.rest('GET', '/databases', { action, schema: z.array(dbRow), query: { domain: sub.name } });
    if (!rows.some(r => r.id === databaseId)) throw new ProviderError('base de datos no encontrada', { provider: 'plesk', action, kind: 'not_found' });
  }

  async createDatabase(ref: SubscriptionRef, input: { name: string; type: 'mysql' | 'postgresql' }): Promise<{ id: number }> {
    this.assertWrite('createDatabase');
    const { t, sub } = await this.subscription(ref, 'createDatabase');
    const server = await this.defaultDbServer(t, input.type, 'createDatabase');
    if (!server) throw unsupported('plesk', 'createDatabase');
    const r = await t.rest('POST', '/databases', { action: 'createDatabase', schema: createdId, body: { name: input.name, type: input.type, parent_domain: { name: sub.name }, server_id: server.id } });
    return { id: r.id };
  }

  async deleteDatabase(ref: SubscriptionRef, databaseId: number): Promise<void> {
    this.assertWrite('deleteDatabase');
    await this.ownedDatabase(ref, databaseId, 'deleteDatabase');
    const { t } = await this.subscription(ref, 'deleteDatabase');
    await t.rest('DELETE', '/databases/:id', { action: 'deleteDatabase', schema: anyJson, params: { id: databaseId } });
  }

  async listDatabaseUsers(ref: SubscriptionRef): Promise<DatabaseUser[]> {
    const { t, sub } = await this.subscription(ref, 'listDatabaseUsers');
    const dbs = await t.rest('GET', '/databases', { action: 'listDatabaseUsers', schema: z.array(dbRow), query: { domain: sub.name } });
    const lists = await Promise.all(dbs.map(d => t.rest('GET', '/dbusers', { action: 'listDatabaseUsers', schema: z.array(dbUserRow), query: { dbId: d.id } })));
    // Solo los usuarios de bases de datos de esta suscripción (se vuelve a comprobar el database_id).
    return lists.flatMap((list, i) => list.filter(u => (u.database_id ?? dbs[i]!.id) === dbs[i]!.id).map(u => ({ id: u.id, login: u.login, databaseId: dbs[i]!.id })));
  }

  private async ownedDbUser(ref: SubscriptionRef, userId: number, action: string): Promise<void> {
    if (!(await this.listDatabaseUsers(ref)).some(u => u.id === userId)) throw new ProviderError('usuario de base de datos no encontrado', { provider: 'plesk', action, kind: 'not_found' });
  }

  async createDatabaseUser(ref: SubscriptionRef, input: { databaseId: number; login: string; password: string }): Promise<{ id: number }> {
    this.assertWrite('createDatabaseUser');
    await this.ownedDatabase(ref, input.databaseId, 'createDatabaseUser');
    const { t } = await this.subscription(ref, 'createDatabaseUser');
    const r = await t.rest('POST', '/dbusers', { action: 'createDatabaseUser', schema: createdId, body: { login: input.login, password: input.password, database_id: input.databaseId } });
    return { id: r.id };
  }

  async updateDatabaseUserPassword(ref: SubscriptionRef, userId: number, password: string): Promise<void> {
    this.assertWrite('updateDatabaseUserPassword');
    await this.ownedDbUser(ref, userId, 'updateDatabaseUserPassword');
    const { t } = await this.subscription(ref, 'updateDatabaseUserPassword');
    await t.rest('PUT', '/dbusers/:id', { action: 'updateDatabaseUserPassword', schema: anyJson, params: { id: userId }, body: { password } });
  }

  async deleteDatabaseUser(ref: SubscriptionRef, userId: number): Promise<void> {
    this.assertWrite('deleteDatabaseUser');
    await this.ownedDbUser(ref, userId, 'deleteDatabaseUser');
    const { t } = await this.subscription(ref, 'deleteDatabaseUser');
    await t.rest('DELETE', '/dbusers/:id', { action: 'deleteDatabaseUser', schema: anyJson, params: { id: userId } });
  }

  // ─── subdominios y alias (XML `subdomain`, `site-alias`) ──────────────────

  private async subdomainRows(ref: SubscriptionRef, action: string): Promise<{ id: number; name: string; documentRoot: string }[]> {
    const { t, sub } = await this.subscription(ref, action);
    const root = await t.xml(packet(xml('subdomain', xml('get', xml('filter', xml('parent-name', sub.name))))), { action, operator: 'subdomain.get' });
    const results = xmlOk(root, 'subdomain', 'get', action);
    return results
      .map(r => {
        const data = child(r, 'data');
        const short = textAt(data, 'name') ?? '';
        const props = new Map([...properties(data), ...properties(child(data, 'properties'))]);
        const id = numText(textAt(r, 'id'));
        const full = short.endsWith(`.${sub.name}`) ? short : `${short}.${sub.name}`;
        return id === null || !short ? null : { id, name: full.toLowerCase(), documentRoot: props.get('www_root') ?? `/${full}` };
      })
      .filter((x): x is { id: number; name: string; documentRoot: string } => x !== null);
  }

  async listSubdomains(ref: SubscriptionRef): Promise<Subdomain[]> {
    return (await this.subdomainRows(ref, 'listSubdomains')).map(({ name, documentRoot }) => ({ name, documentRoot }));
  }

  async createSubdomain(ref: SubscriptionRef, input: { name: string; documentRoot?: string }): Promise<void> {
    this.assertWrite('createSubdomain');
    const { t, sub } = await this.subscription(ref, 'createSubdomain');
    const root = await t.xml(
      packet(xml('subdomain', xml('add', xml('parent', sub.name), xml('name', input.name), input.documentRoot ? xml('property', xml('name', 'www_root'), xml('value', input.documentRoot)) : null))),
      { action: 'createSubdomain', operator: 'subdomain.add' },
    );
    xmlOk(root, 'subdomain', 'add', 'createSubdomain');
  }

  async deleteSubdomain(ref: SubscriptionRef, name: string): Promise<void> {
    this.assertWrite('deleteSubdomain');
    const row = (await this.subdomainRows(ref, 'deleteSubdomain')).find(s => s.name === name.toLowerCase());
    if (!row) throw new ProviderError('subdominio no encontrado', { provider: 'plesk', action: 'deleteSubdomain', kind: 'not_found' });
    const { t } = await this.subscription(ref, 'deleteSubdomain');
    const root = await t.xml(packet(xml('subdomain', xml('del', xml('filter', xml('id', row.id))))), { action: 'deleteSubdomain', operator: 'subdomain.del' });
    xmlOk(root, 'subdomain', 'del', 'deleteSubdomain');
  }

  private async aliasRows(ref: SubscriptionRef, action: string): Promise<(SiteAlias & { id: number })[]> {
    const { t, sub } = await this.subscription(ref, action);
    const root = await t.xml(packet(xml('site-alias', xml('get', xml('filter', xml('site-id', sub.id))))), { action, operator: 'site-alias.get' });
    return xmlOk(root, 'site-alias', 'get', action)
      .map(r => {
        const info = child(r, 'info');
        const id = numText(textAt(r, 'id'));
        const name = textAt(info, 'name');
        return id === null || !name ? null : { id, name: name.toLowerCase(), web: boolText(textAt(info, 'pref/web')), mail: boolText(textAt(info, 'pref/mail')) };
      })
      .filter((x): x is SiteAlias & { id: number } => x !== null);
  }

  async listSiteAliases(ref: SubscriptionRef): Promise<SiteAlias[]> {
    return (await this.aliasRows(ref, 'listSiteAliases')).map(({ name, web, mail }) => ({ name, web, mail }));
  }

  async createSiteAlias(ref: SubscriptionRef, input: { name: string; web?: boolean; mail?: boolean }): Promise<void> {
    this.assertWrite('createSiteAlias');
    const { t, sub } = await this.subscription(ref, 'createSiteAlias');
    const root = await t.xml(
      packet(xml('site-alias', xml('create', xml('site-id', sub.id), xml('pref', xml('web', input.web ?? true), xml('mail', input.mail ?? false)), xml('name', input.name.toLowerCase())))),
      { action: 'createSiteAlias', operator: 'site-alias.create' },
    );
    xmlOk(root, 'site-alias', 'create', 'createSiteAlias');
  }

  async deleteSiteAlias(ref: SubscriptionRef, name: string): Promise<void> {
    this.assertWrite('deleteSiteAlias');
    const row = (await this.aliasRows(ref, 'deleteSiteAlias')).find(a => a.name === name.toLowerCase());
    if (!row) throw new ProviderError('alias no encontrado', { provider: 'plesk', action: 'deleteSiteAlias', kind: 'not_found' });
    const { t } = await this.subscription(ref, 'deleteSiteAlias');
    const root = await t.xml(packet(xml('site-alias', xml('delete', xml('filter', xml('id', row.id))))), { action: 'deleteSiteAlias', operator: 'site-alias.delete' });
    xmlOk(root, 'site-alias', 'delete', 'deleteSiteAlias');
  }

  // ─── WordPress (CLI `extension --exec wp-toolkit`) ────────────────────────

  async listWordPress(ref: SubscriptionRef): Promise<WordPressInstance[]> {
    const { t, sub } = await this.subscription(ref, 'listWordPress');
    const r = await t.cli('extension', ['--exec', 'wp-toolkit', '--list', '-domain-name', sub.name, '-format', 'json'], { action: 'listWordPress' });
    let raw: unknown;
    try {
      raw = r.stdout.trim() === '' ? [] : JSON.parse(r.stdout);
    } catch {
      throw new ProviderError('wp-toolkit: salida no JSON', { provider: 'plesk', action: 'listWordPress', kind: 'invalid_response' });
    }
    const parsed = z.array(wpRow).safeParse(Array.isArray(raw) ? raw : []);
    if (!parsed.success) throw new ProviderError('wp-toolkit: salida con otra forma', { provider: 'plesk', action: 'listWordPress', kind: 'invalid_response' });
    return parsed.data.map(w => ({
      id: w.id,
      url: w.siteUrl ?? w.url ?? `https://${sub.name}`,
      path: w.path ?? w.installationPath ?? '/',
      version: w.version ?? '—',
      updateAvailable: w.updateAvailable ?? (typeof w.availableUpdate === 'string' ? w.availableUpdate !== '' : !!w.availableUpdate),
      pluginsWithUpdates: w.pluginsWithUpdates ?? 0,
      themesWithUpdates: w.themesWithUpdates ?? 0,
    }));
  }

  async installWordPress(ref: SubscriptionRef, input: { path: string; title: string; adminUser: string; adminEmail: string; adminPassword: string; language?: string }): Promise<{ id: number }> {
    this.assertWrite('installWordPress');
    const { t, sub } = await this.subscription(ref, 'installWordPress');
    const params = ['--exec', 'wp-toolkit', '--install', '-domain-name', sub.name, '-path', input.path, '-site-title', input.title, '-admin-login', input.adminUser, '-admin-email', input.adminEmail, '-admin-password', input.adminPassword];
    if (input.language) params.push('-locale', input.language);
    await t.cli('extension', params, { action: 'installWordPress', timeoutMs: BACKUP_TIMEOUT_MS });
    const created = (await this.listWordPress(ref)).find(w => w.path.replace(/\/$/, '') === input.path.replace(/\/$/, ''));
    if (!created) throw new ProviderError('wp-toolkit: instalación no encontrada tras instalar', { provider: 'plesk', action: 'installWordPress', kind: 'api_error' });
    return { id: created.id };
  }

  async updateWordPress(ref: SubscriptionRef, instanceId: number): Promise<void> {
    this.assertWrite('updateWordPress');
    if (!(await this.listWordPress(ref)).some(w => w.id === instanceId)) throw new ProviderError('instalación no encontrada', { provider: 'plesk', action: 'updateWordPress', kind: 'not_found' });
    const { t } = await this.subscription(ref, 'updateWordPress');
    await t.cli('extension', ['--exec', 'wp-toolkit', '--update', '-instance-id', String(instanceId)], { action: 'updateWordPress', timeoutMs: BACKUP_TIMEOUT_MS });
  }

  // ─── copias de seguridad (XML `backup-manager`, CLI `pleskbackup`) ────────

  async listBackups(ref: SubscriptionRef): Promise<Backup[]> {
    const { t, sub } = await this.subscription(ref, 'listBackups');
    const root = await t.xml(packet(xml('backup-manager', xml('get-local-backup-list', xml('webspace-id', sub.id)))), { action: 'listBackups', operator: 'backup-manager.get-local-backup-list' });
    const results = xmlOk(root, 'backup-manager', 'get-local-backup-list', 'listBackups');
    const files = results.flatMap(r => [...allAt(r, 'files/file'), ...childrenNamed(r, 'file')]);
    return files
      .map((f): Backup | null => {
        const name = textAt(f, 'name');
        if (!name) return null;
        return {
          id: name,
          createdAt: backupDate(textAt(f, 'creation-date') ?? textAt(f, 'date') ?? fromBackupName(name)),
          sizeMb: toMb(numText(textAt(f, 'size'))),
          kind: /manual/i.test(name) ? 'manual' : 'scheduled',
          status: 'ok',
        };
      })
      .filter((b): b is Backup => b !== null)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  async createBackup(ref: SubscriptionRef): Promise<{ id: string }> {
    this.assertWrite('createBackup');
    const { t, sub } = await this.subscription(ref, 'createBackup');
    await t.cli('pleskbackup', ['--domains-name', sub.name], { action: 'createBackup', timeoutMs: BACKUP_TIMEOUT_MS });
    return { id: `manual-${this.now()}` };
  }

  /**
   * Restaurar NO se hace desde el panel (decisión 2026-12-19): `pleskrestore` por la CLI bloquea la
   * llamada durante minutos, sobrescribe la web y el correo, y necesita la ruta del fichero en el
   * repositorio del servidor. Se pide por ticket con la copia elegida.
   */
  async restoreBackup(): Promise<void> {
    throw unsupported('plesk', 'restoreBackup');
  }

  // ─── PHP y HTTPS (XML `webspace`, `php-handler`) ──────────────────────────

  private async phpHandlers(t: PleskTransport, action: string): Promise<string[]> {
    const root = await t.xml(packet(xml('php-handler', xml('get', xml('filter')))), { action, operator: 'php-handler.get' });
    const results = xmlOk(root, 'php-handler', 'get', action);
    return results
      .filter(r => (textAt(r, 'status') ?? 'ok') === 'ok' || textAt(r, 'status') === 'enabled')
      .map(r => textAt(r, 'id'))
      .filter((id): id is string => !!id && phpVersionOfHandler(id) !== null);
  }

  async getPhpSettings(ref: SubscriptionRef): Promise<PhpSettings> {
    const { t, sub } = await this.subscription(ref, 'getPhpSettings');
    const [data, handlers] = await Promise.all([this.webspaceData(t, sub, ['hosting', 'php-settings'], 'getPhpSettings'), this.phpHandlers(t, 'getPhpSettings').catch(() => [])]);
    const handler = properties(at(data, 'hosting/vrt_hst')).get('php_handler_id') ?? null;
    const settings = properties(at(data, 'php-settings'), 'setting');
    const available = [...new Set(handlers.map(phpVersionOfHandler).filter((v): v is string => v !== null))].sort((a, b) => Number(a) - Number(b) || a.localeCompare(b, 'en', { numeric: true }));
    const version = phpVersionOfHandler(handler) ?? '—';
    return {
      version,
      available: available.length ? available : version === '—' ? [] : [version],
      memoryLimit: settings.get('memory_limit') ?? null,
      maxExecutionTime: numText(settings.get('max_execution_time') ?? null),
      uploadMaxFilesize: settings.get('upload_max_filesize') ?? null,
      postMaxSize: settings.get('post_max_size') ?? null,
    };
  }

  async updatePhpSettings(ref: SubscriptionRef, input: Partial<Omit<PhpSettings, 'available'>>): Promise<void> {
    this.assertWrite('updatePhpSettings');
    const { t, sub } = await this.subscription(ref, 'updatePhpSettings');
    const ops: ReturnType<typeof xml>[] = [];
    if (input.version) {
      const handlers = await this.phpHandlers(t, 'updatePhpSettings');
      const flavour = handlerFlavour(sub.hosting.get('php_handler_id'));
      const candidates = handlers.filter(h => phpVersionOfHandler(h) === input.version);
      const handler = candidates.find(h => handlerFlavour(h) === flavour) ?? candidates.find(h => handlerFlavour(h) === 'fpm') ?? candidates[0];
      if (!handler) throw new ProviderError('versión de PHP no disponible', { provider: 'plesk', action: 'updatePhpSettings', kind: 'api_error' });
      ops.push(xml('set', xml('filter', xml('id', sub.id)), xml('values', xml('hosting', xml('vrt_hst', xml('property', xml('name', 'php_handler_id'), xml('value', handler)))))));
    }
    const settings: [string, string | number | null | undefined][] = [
      ['memory_limit', input.memoryLimit],
      ['max_execution_time', input.maxExecutionTime],
      ['upload_max_filesize', input.uploadMaxFilesize],
      ['post_max_size', input.postMaxSize],
    ];
    const changed = settings.filter((s): s is [string, string | number] => s[1] !== undefined && s[1] !== null);
    if (changed.length) ops.push(xml('set', xml('filter', xml('id', sub.id)), xml('values', xml('php-settings', changed.map(([n, v]) => xml('setting', xml('name', n), xml('value', v)))))));
    if (!ops.length) return;
    const root = await t.xml(packet(xml('webspace', ops)), { action: 'updatePhpSettings', operator: 'webspace.set' });
    xmlOk(root, 'webspace', 'set', 'updatePhpSettings');
    this.forget(ref);
  }

  async setForceHttps(ref: SubscriptionRef, enabled: boolean): Promise<void> {
    this.assertWrite('setForceHttps');
    const { t, sub } = await this.subscription(ref, 'setForceHttps');
    const root = await t.xml(
      packet(xml('webspace', xml('set', xml('filter', xml('id', sub.id)), xml('values', xml('hosting', xml('vrt_hst', xml('property', xml('name', 'ssl-redirect'), xml('value', enabled)))))))),
      { action: 'setForceHttps', operator: 'webspace.set' },
    );
    xmlOk(root, 'webspace', 'set', 'setForceHttps');
    this.forget(ref);
  }

  // ─── seguridad (Let's Encrypt, `protected-dir`) ───────────────────────────

  async issueLetsEncrypt(ref: SubscriptionRef, input: { domains: string[]; email: string; includeWww: boolean }): Promise<void> {
    this.assertWrite('issueLetsEncrypt');
    const { t, sub } = await this.subscription(ref, 'issueLetsEncrypt');
    const allowed = new Set([sub.name, ...(await this.subdomainRows(ref, 'issueLetsEncrypt')).map(s => s.name), ...(await this.aliasRows(ref, 'issueLetsEncrypt')).map(a => a.name)]);
    const names = new Set<string>();
    for (const d of input.domains.map(x => x.toLowerCase())) {
      if (!allowed.has(d)) throw new ProviderError('dominio fuera de la suscripción', { provider: 'plesk', action: 'issueLetsEncrypt', kind: 'not_found' });
      names.add(d);
      if (input.includeWww && !d.startsWith('www.')) names.add(`www.${d}`);
    }
    if (names.size === 0) throw new ProviderError('sin dominios', { provider: 'plesk', action: 'issueLetsEncrypt', kind: 'api_error' });
    await t.cli('extension', ['--exec', 'letsencrypt', 'cli.php', ...[...names].flatMap(n => ['-d', n]), '-m', input.email], { action: 'issueLetsEncrypt', timeoutMs: LETSENCRYPT_TIMEOUT_MS });
    this.forget(ref);
  }

  private async protectedRows(ref: SubscriptionRef, action: string): Promise<(ProtectedDirectory & { id: number })[]> {
    const { t, sub } = await this.subscription(ref, action);
    const root = await t.xml(packet(xml('protected-dir', xml('get', xml('filter', xml('site-id', sub.id))))), { action, operator: 'protected-dir.get' });
    return xmlOk(root, 'protected-dir', 'get', action)
      .map(r => {
        const id = numText(textAt(r, 'id'));
        const data = child(r, 'data');
        const name = textAt(data, 'name');
        if (id === null || name === null) return null;
        const users = [...allAt(data, 'user/login'), ...allAt(data, 'users/user/login')].map(n => n.text.trim()).filter(Boolean);
        return { id, path: `/${name.replace(/^\/+/, '')}`, realm: textAt(data, 'header') ?? '', users };
      })
      .filter((x): x is ProtectedDirectory & { id: number } => x !== null);
  }

  async listProtectedDirectories(ref: SubscriptionRef): Promise<ProtectedDirectory[]> {
    return (await this.protectedRows(ref, 'listProtectedDirectories')).map(({ path, realm, users }) => ({ path, realm, users }));
  }

  async createProtectedDirectory(ref: SubscriptionRef, input: { path: string; realm: string; user: string; password: string }): Promise<void> {
    this.assertWrite('createProtectedDirectory');
    const { t, sub } = await this.subscription(ref, 'createProtectedDirectory');
    const name = input.path.replace(/^\/+/, '');
    const root = await t.xml(packet(xml('protected-dir', xml('add', xml('site-id', sub.id), xml('name', name), xml('header', input.realm)))), { action: 'createProtectedDirectory', operator: 'protected-dir.add' });
    const id = numText(textAt(xmlOk(root, 'protected-dir', 'add', 'createProtectedDirectory')[0], 'id'));
    if (id === null) throw new ProviderError('protected-dir sin id', { provider: 'plesk', action: 'createProtectedDirectory', kind: 'invalid_response' });
    const rootUser = await t.xml(packet(xml('protected-dir', xml('add-user', xml('pd-id', id), xml('login', input.user), xml('password', input.password)))), { action: 'createProtectedDirectory', operator: 'protected-dir.add-user' });
    xmlOk(rootUser, 'protected-dir', 'add-user', 'createProtectedDirectory');
  }

  async deleteProtectedDirectory(ref: SubscriptionRef, path: string): Promise<void> {
    this.assertWrite('deleteProtectedDirectory');
    const norm = `/${path.replace(/^\/+/, '')}`;
    const row = (await this.protectedRows(ref, 'deleteProtectedDirectory')).find(p => p.path === norm);
    if (!row) throw new ProviderError('directorio no encontrado', { provider: 'plesk', action: 'deleteProtectedDirectory', kind: 'not_found' });
    const { t } = await this.subscription(ref, 'deleteProtectedDirectory');
    const root = await t.xml(packet(xml('protected-dir', xml('delete', xml('filter', xml('id', row.id))))), { action: 'deleteProtectedDirectory', operator: 'protected-dir.delete' });
    xmlOk(root, 'protected-dir', 'delete', 'deleteProtectedDirectory');
  }
}

function backupDate(raw: string | null): string {
  if (!raw) return new Date(0).toISOString();
  const d = new Date(/T|Z$/.test(raw) ? raw : `${raw.trim().replace(' ', 'T')}Z`);
  return Number.isNaN(d.getTime()) ? new Date(0).toISOString() : d.toISOString();
}

/** `backup_info_2412190300.xml` → `2024-12-19T03:00:00Z` (nombre por defecto de los ficheros de Plesk). */
export function fromBackupName(name: string): string | null {
  const m = /(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})(?:\D|$)/.exec(name);
  if (!m) return null;
  return `20${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}:00Z`;
}
