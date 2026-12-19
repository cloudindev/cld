import { describe, expect, it } from 'vitest';
import { buildPleskCliCall, createPleskHosting, findPleskServer, parsePleskServers, PleskCliRejected } from './plesk';
import { PleskHosting, phpVersionOfHandler, fromBackupName } from './plesk-client';
import { PleskDns, relativeHost, toPleskRecord } from './plesk-dns';
import { escapeXml, packet, parseXml, textAt, xml, XmlParseError } from './plesk-xml';
import type { SubscriptionRef } from './types';

// Cliente real de Plesk contra un Plesk FALSO (fetch simulado con respuestas como las de la documentación
// de Obsidian). Comprueba el aislamiento por suscripción, el interruptor de escritura, los errores y
// que los registros no llevan datos del cliente ni la clave.

const SERVER = { id: 3, host: 's3.example.test', apiKey: 'clave-secreta-de-pruebas', port: 8443 };
const REF: SubscriptionRef = { serverId: 3, domain: 'panaderia-espiga-demo.es', systemUser: 'espigademo' };

interface Call {
  url: URL;
  method: string;
  headers: Record<string, string>;
  body: string;
}

const ok = (inner = '') => `<result><status>ok</status>${inner}</result>`;
const err = (code: number) => `<result><status>error</status><errcode>${code}</errcode><errtext>x</errtext></result>`;

function handleXml(body: string): string {
  const wrap = (s: string) => `<?xml version="1.0"?><packet version="1.6.9.1">${s}</packet>`;
  if (body.includes('<webspace><get>')) {
    if (body.includes('<name>panaderia-espiga-demo.es</name>') || body.includes('<id>12</id>')) {
      return wrap(
        `<webspace><get>${ok(
          `<id>12</id><data><gen_info><name>panaderia-espiga-demo.es</name><status>0</status><real_size>1929379840</real_size><dns_ip_address>192.0.2.13</dns_ip_address></gen_info>` +
            `<hosting><vrt_hst><property><name>ftp_login</name><value>espigademo</value></property><property><name>php_handler_id</name><value>plesk-php82-fpm</value></property><property><name>ssl</name><value>true</value></property><property><name>certificate_name</name><value>Lets Encrypt panaderia</value></property><property><name>ssl-redirect</name><value>true</value></property><ip_address>192.0.2.13</ip_address></vrt_hst></hosting>` +
            `<limits><limit><name>disk_space</name><value>21474836480</value></limit><limit><name>max_traffic</name><value>-1</value></limit><limit><name>max_box</name><value>50</value></limit></limits>` +
            `<stat><traffic>5368709120</traffic><box>2</box><db>1</db><wu>1</wu><subdom>1</subdom></stat>` +
            `<disk_usage><httpdocs>1073741824</httpdocs><mailboxes>536870912</mailboxes><dbases>104857600</dbases><logs>10485760</logs></disk_usage>` +
            `<php-settings><setting><name>memory_limit</name><value>256M</value></setting><setting><name>max_execution_time</name><value>60</value></setting></php-settings></data>`,
        )}</get></webspace>`,
      );
    }
    if (body.includes('<name>otro-sitio.es</name>')) {
      return wrap(`<webspace><get>${ok('<id>40</id><data><gen_info><name>otro-sitio.es</name><status>0</status></gen_info><hosting><vrt_hst><property><name>ftp_login</name><value>otro</value></property></vrt_hst></hosting></data>')}</get></webspace>`);
    }
    return wrap(`<webspace><get>${err(1013)}</get></webspace>`);
  }
  if (body.includes('<mail><get_info>')) {
    return wrap(
      `<mail><get_info>${ok('<mailname><id>1</id><name>info</name><mailbox><enabled>true</enabled><quota>2147483648</quota></mailbox><mailbox-usage>851443712</mailbox-usage><alias>hola</alias><forwarding><enabled>false</enabled></forwarding><autoresponder><enabled>false</enabled></autoresponder></mailname>')}${ok('<mailname><id>2</id><name>pedidos</name><mailbox><enabled>true</enabled><quota>-1</quota></mailbox><forwarding><enabled>true</enabled><address>dueno@example.org</address></forwarding><autoresponder><enabled>true</enabled><subject>Vacaciones</subject><text><![CDATA[Volvemos el <lunes> & más]]></text></autoresponder></mailname>')}</get_info></mail>`,
    );
  }
  if (body.includes('<mail><update>')) return wrap(`<mail><update><set>${ok()}</set></update></mail>`);
  if (body.includes('<mail><create>')) return wrap(`<mail><create>${ok('<mailname><id>9</id><name>nuevo</name></mailname>')}</create></mail>`);
  if (body.includes('<mail><remove>')) return wrap(`<mail><remove>${ok()}</remove></mail>`);
  if (body.includes('<php-handler><get>')) return wrap(`<php-handler><get>${['plesk-php74-fpm', 'plesk-php82-fpm', 'plesk-php83-fpm', 'plesk-php83-fastcgi'].map(h => ok(`<id>${h}</id>`)).join('')}</get></php-handler>`);
  if (body.includes('<webspace><set>')) return wrap(`<webspace><set>${ok()}</set></webspace>`);
  if (body.includes('<subdomain><get>')) return wrap(`<subdomain><get>${ok('<id>5</id><data><parent>panaderia-espiga-demo.es</parent><name>tienda</name><property><name>www_root</name><value>/tienda.panaderia-espiga-demo.es</value></property></data>')}</get></subdomain>`);
  if (body.includes('<site-alias><get>')) return wrap(`<site-alias><get>${ok('<id>7</id><info><pref><web>true</web><mail>false</mail></pref><site-id>12</site-id><name>espiga.com</name></info>')}</get></site-alias>`);
  if (body.includes('<subdomain><del>')) return wrap(`<subdomain><del>${ok()}</del></subdomain>`);
  return wrap('<system><status>error</status><errcode>1014</errcode><errtext>parser</errtext></system>');
}

function fakePlesk(options: { failStatus?: number; hang?: boolean } = {}) {
  const calls: Call[] = [];
  const logs: Record<string, unknown>[] = [];
  const fetchImpl = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(String(input));
    const headers = Object.fromEntries(Object.entries((init?.headers ?? {}) as Record<string, string>));
    const body = typeof init?.body === 'string' ? init.body : '';
    calls.push({ url, method: init?.method ?? 'GET', headers, body });
    if (options.hang) {
      return new Promise<Response>((_, reject) => init?.signal?.addEventListener('abort', () => reject(new Error('aborted'))));
    }
    if (options.failStatus) return new Response('{"code":0,"message":"no"}', { status: options.failStatus });
    if (url.pathname === '/enterprise/control/agent.php') return new Response(handleXml(body), { status: 200, headers: { 'Content-Type': 'text/xml' } });
    const p = url.pathname.replace('/api/v2', '');
    const json = (v: unknown, status = 200) => new Response(JSON.stringify(v), { status, headers: { 'Content-Type': 'application/json' } });
    if (p === '/extensions') return json([{ id: 'wp-toolkit', active: true }, { id: 'letsencrypt', active: true }]);
    if (p === '/ftpusers' && init?.method === 'GET') return json(url.searchParams.get('domain') === REF.domain ? [{ name: 'espiga_ftp', home: '/httpdocs', quota: -1 }] : []);
    if (p.startsWith('/ftpusers')) return json({ name: 'x' });
    if (p === '/dbservers') return json([{ id: 1, host: 'localhost', port: 3306, type: 'mysql', default: true }]);
    if (p === '/databases' && init?.method === 'GET') return json(url.searchParams.get('domain') === REF.domain ? [{ id: 21, name: 'wp_demo', type: 'mysql', server_id: 1 }] : []);
    if (p === '/databases' && init?.method === 'POST') return json({ id: 22 });
    if (p === '/dbusers' && init?.method === 'GET') return json(url.searchParams.get('dbId') === '21' ? [{ id: 31, login: 'wp_user', database_id: 21 }] : []);
    if (p.startsWith('/databases/') || p.startsWith('/dbusers')) return json({ status: 'success' });
    if (p.startsWith('/cli/')) {
      const params = (JSON.parse(body) as { params: string[] }).params;
      if (params.includes('--list')) return json({ code: 0, stdout: JSON.stringify([{ id: 4, siteUrl: 'https://panaderia-espiga-demo.es', path: '/httpdocs', version: '6.6.2', availableUpdate: '6.7.1' }]), stderr: '' });
      if (params[0] === '--info') return json({ code: 0, stdout: 'Spam filter status: on\n', stderr: '' });
      return json({ code: 0, stdout: '', stderr: '' });
    }
    if (p === '/domains') return json(url.searchParams.get('name') === REF.domain ? [{ id: 12, name: REF.domain }] : []);
    if (p === '/dns/records' && init?.method === 'GET') {
      return json([
        { id: 100, type: 'NS', host: 'panaderia-espiga-demo.es.', value: 'ns1.cloudinhosting.com.', opt: '', ttl: 86400 },
        { id: 101, type: 'A', host: 'panaderia-espiga-demo.es.', value: '192.0.2.13', opt: '', ttl: 0 },
        { id: 102, type: 'MX', host: 'panaderia-espiga-demo.es.', value: 'mail.panaderia-espiga-demo.es.', opt: '10', ttl: 3600 },
        { id: 103, type: 'SOA', host: 'panaderia-espiga-demo.es.', value: 'x', opt: '', ttl: 3600 },
        { id: 104, type: 'CNAME', host: 'www.panaderia-espiga-demo.es.', value: 'panaderia-espiga-demo.es.', opt: '', ttl: 3600 },
      ]);
    }
    if (p === '/dns/records' && init?.method === 'POST') return json({ id: 150 });
    if (p.startsWith('/dns/records/')) return json({ status: 'success' });
    return json({ message: 'no existe' }, 404);
  }) as typeof fetch;
  const logger = { info: (f: Record<string, unknown>) => logs.push(f), warn: (f: Record<string, unknown>) => logs.push(f) };
  return { calls, logs, fetchImpl, logger };
}

function client(writeEnabled = true, fake = fakePlesk()) {
  return { fake, plesk: new PleskHosting({ servers: [SERVER], writeEnabled, fetchImpl: fake.fetchImpl, logger: fake.logger }) };
}

const writes = (calls: Call[]) => calls.filter(c => c.method !== 'GET' && !(c.url.pathname.endsWith('agent.php') && /<get(_info)?>|get-local/.test(c.body)) && !c.url.pathname.includes('/cli/'));

describe('XML de Plesk', () => {
  it('escapa todo el texto: un dato no puede abrir ni cerrar etiquetas', () => {
    const evil = 'info</name><password><value>x</value></password><name>';
    const s = xml('name', evil).raw;
    expect(s).toBe(`<name>${escapeXml(evil)}</name>`);
    expect(parseXml(s).children).toHaveLength(0);
    expect(textAt(parseXml(`<a>${s}</a>`), 'name')).toBe(evil);
    expect(() => xml('na me', 'x')).toThrow();
  });
  it('lee respuestas: CDATA, entidades, autocerrados; rechaza XML roto', () => {
    const root = parseXml('<?xml version="1.0"?><packet><a x="1"><b>1 &amp; 2</b><c/><d><![CDATA[<hola>]]></d></a></packet>');
    expect(textAt(root, 'a/b')).toBe('1 & 2');
    expect(textAt(root, 'a/d')).toBe('<hola>');
    expect(textAt(root, 'a/c')).toBe('');
    expect(() => parseXml('<a><b></a>')).toThrow(XmlParseError);
    expect(() => parseXml('<a>')).toThrow(XmlParseError);
    expect(packet(xml('mail')).startsWith('<?xml')).toBe(true);
  });
});

describe('configuración y CLI', () => {
  it('servidor por id de WHMCS o por nombre', () => {
    const servers = parsePleskServers(JSON.stringify([{ id: 3, host: 's3.example.test', apiKey: '12345678', hostnames: ['plesk03.example.test'] }]));
    expect(findPleskServer(servers, 3)?.host).toBe('s3.example.test');
    expect(findPleskServer(servers, 99, 'PLESK03.example.test.')?.id).toBe(3);
    expect(findPleskServer(servers, 99, 'otro.example.test')).toBeNull();
    expect(() => parsePleskServers(JSON.stringify([{ id: 3, host: 'a.b', apiKey: '12345678' }, { id: 3, host: 'c.d', apiKey: '12345678' }]))).toThrow(/repetido/);
  });
  it('extension --exec: solo letsencrypt (cli.php) y wp-toolkit, con sus opciones', () => {
    expect(buildPleskCliCall('extension', ['--exec', 'wp-toolkit', '--list', '-domain-name', 'a.es', '-format', 'json']).body.params).toHaveLength(7);
    expect(buildPleskCliCall('extension', ['--exec', 'letsencrypt', 'cli.php', '-d', 'a.es', '-m', 'x@a.es']).utility).toBe('extension');
    expect(() => buildPleskCliCall('extension', ['--exec', 'letsencrypt', 'otro.php'])).toThrow(PleskCliRejected);
    expect(() => buildPleskCliCall('extension', ['--exec', 'wp-toolkit', '--remove'])).toThrow(PleskCliRejected);
    // Un valor del cliente que empiece por «-» cuenta como opción y se rechaza.
    expect(() => buildPleskCliCall('extension', ['--exec', 'wp-toolkit', '--install', '-admin-password', '--wp-cli'])).toThrow(PleskCliRejected);
    expect(() => buildPleskCliCall('pleskrestore', ['--restore'])).toThrow(PleskCliRejected);
    expect(() => buildPleskCliCall('dns', ['--reset', 'a.es', '-ip', '192.0.2.1'])).not.toThrow();
    expect(() => buildPleskCliCall('dns', ['--del', 'a.es'])).toThrow(PleskCliRejected);
  });
  it('sin servidores: «no configurado» sin llamar a nada', async () => {
    const p = createPleskHosting({ servers: [], writeEnabled: false });
    await expect(p.listMailboxes(REF)).rejects.toMatchObject({ kind: 'not_configured' });
  });
  it('servicio en un servidor sin clave: not_configured', async () => {
    const { plesk, fake } = client();
    await expect(plesk.overview({ ...REF, serverId: 9 })).rejects.toMatchObject({ kind: 'not_configured' });
    expect(fake.calls).toHaveLength(0);
  });
  it('utilidades', () => {
    expect(phpVersionOfHandler('plesk-php82-fpm')).toBe('8.2');
    expect(phpVersionOfHandler('plesk-php7.4-fastcgi')).toBe('7.4');
    expect(phpVersionOfHandler('module')).toBeNull();
    expect(fromBackupName('backup_info_2412190300.xml')).toBe('2024-12-19T03:00:00Z');
  });
});

describe('cliente real de Plesk (Plesk falso)', () => {
  it('resumen: suscripción por dominio, autenticación con KEY, datos en MB', async () => {
    const { plesk, fake } = client();
    const o = await plesk.overview(REF);
    expect(o).toMatchObject({ domain: REF.domain, status: 'active', phpVersion: '8.2', phpHandler: 'FPM', sslEnabled: true, forceHttps: true, diskLimitMb: 20480, trafficLimitMb: null, databaseServer: 'MySQL / MariaDB' });
    expect(o.diskUsedMb).toBeCloseTo(1840, 0);
    const xmlCall = fake.calls.find(c => c.url.pathname.endsWith('agent.php'))!;
    expect(xmlCall.headers.KEY).toBe(SERVER.apiKey);
    expect(xmlCall.url.port).toBe('8443');
    expect(fake.calls.find(c => c.url.pathname.startsWith('/api/v2'))!.headers['X-API-Key']).toBe(SERVER.apiKey);
  });

  it('si el usuario del sistema no coincide con el de WHMCS, no toca nada (not_found)', async () => {
    const { plesk } = client();
    await expect(plesk.listMailboxes({ ...REF, systemUser: 'otro_usuario' })).rejects.toMatchObject({ kind: 'not_found' });
  });

  it('sin usuario del sistema en WHMCS tampoco: no se puede asegurar que la suscripción sea la del servicio', async () => {
    const { plesk } = client();
    await expect(plesk.listMailboxes({ ...REF, systemUser: null })).rejects.toMatchObject({ kind: 'not_found' });
    await expect(plesk.listMailboxes({ ...REF, systemUser: '' })).rejects.toMatchObject({ kind: 'not_found' });
  });

  it('suscripción inexistente en el servidor: not_found (error 1013 de la API XML)', async () => {
    const { plesk } = client();
    await expect(plesk.overview({ ...REF, domain: 'no-existe.es', systemUser: null })).rejects.toMatchObject({ kind: 'not_found' });
  });

  it('buzones: alias, reenvío, autorrespuesta (CDATA), cuota y antispam', async () => {
    const { plesk, fake } = client();
    const boxes = await plesk.listMailboxes(REF);
    expect(boxes.map(b => b.address)).toEqual(['info@panaderia-espiga-demo.es', 'pedidos@panaderia-espiga-demo.es']);
    expect(boxes[0]).toMatchObject({ quotaMb: 2048, aliases: ['hola@panaderia-espiga-demo.es'], antispam: true });
    expect(boxes[1]).toMatchObject({ quotaMb: null, forwarding: { enabled: true, addresses: ['dueno@example.org'] }, autoresponder: { enabled: true, subject: 'Vacaciones', text: 'Volvemos el <lunes> & más' } });
    expect(fake.calls.find(c => c.body.includes('<mail><get_info>'))!.body).toContain('<site-id>12</site-id>');
  });

  it('con el interruptor apagado no se envía ninguna escritura', async () => {
    const { plesk, fake } = client(false);
    await expect(plesk.createMailbox(REF, { localPart: 'nuevo', domain: REF.domain, password: 'Clave-Segura-1' })).rejects.toMatchObject({ kind: 'writes_disabled' });
    await expect(plesk.deleteDatabase(REF, 21)).rejects.toMatchObject({ kind: 'writes_disabled' });
    await expect(plesk.setForceHttps(REF, false)).rejects.toMatchObject({ kind: 'writes_disabled' });
    expect(fake.calls).toHaveLength(0);
  });

  it('alta de buzón: XML con la contraseña escapada y solo en el dominio de la suscripción', async () => {
    const { plesk, fake } = client();
    await plesk.createMailbox(REF, { localPart: 'nuevo', domain: REF.domain, password: 'Cl<ave>&1aA', quotaMb: 1024 });
    const body = fake.calls.find(c => c.body.includes('<mail><create>'))!.body;
    expect(body).toContain('<name>nuevo</name>');
    expect(body).toContain('<value>Cl&lt;ave&gt;&amp;1aA</value>');
    expect(body).toContain(`<quota>${1024 * 1024 * 1024}</quota>`);
    await expect(plesk.createMailbox(REF, { localPart: 'x', domain: 'otro-sitio.es', password: 'Clave-Segura-1' })).rejects.toMatchObject({ kind: 'not_found' });
  });

  it('no deja tocar un buzón que no es de la suscripción', async () => {
    const { plesk, fake } = client();
    await expect(plesk.updateMailbox(REF, 'info@otro-sitio.es', { password: 'Clave-Segura-1' })).rejects.toMatchObject({ kind: 'not_found' });
    await expect(plesk.deleteMailbox(REF, 'noexiste@panaderia-espiga-demo.es')).rejects.toMatchObject({ kind: 'not_found' });
    expect(fake.calls.some(c => c.body.includes('<mail><update>') || c.body.includes('<mail><remove>'))).toBe(false);
  });

  it('cambios de buzón: una operación por concepto; alias con alta y baja', async () => {
    const { plesk, fake } = client();
    await plesk.updateMailbox(REF, 'info@panaderia-espiga-demo.es', { aliases: ['ventas@panaderia-espiga-demo.es'], antispam: false, password: 'Nueva-Clave-22' });
    const body = fake.calls.find(c => c.body.includes('<mail><update>'))!.body;
    expect(body).toContain('<add><filter><site-id>12</site-id><mailname><name>info</name><alias>ventas</alias>');
    expect(body).toContain('<remove><filter><site-id>12</site-id><mailname><name>info</name><alias>hola</alias>');
    expect(body).toContain('<password><value>Nueva-Clave-22</value><type>plain</type></password>');
    const cli = fake.calls.filter(c => c.url.pathname === '/api/v2/cli/spamassassin/call').map(c => JSON.parse(c.body).params);
    expect(cli).toContainEqual(['--update', 'info@panaderia-espiga-demo.es', '-status', 'false']);
  });

  it('bases de datos y usuarios: solo los de la suscripción', async () => {
    const { plesk, fake } = client();
    expect(await plesk.listDatabases(REF)).toEqual([{ id: 21, name: 'wp_demo', type: 'mysql', server: 'localhost:3306', sizeMb: null, users: ['wp_user'] }]);
    await expect(plesk.deleteDatabase(REF, 99)).rejects.toMatchObject({ kind: 'not_found' });
    await expect(plesk.deleteDatabaseUser(REF, 99)).rejects.toMatchObject({ kind: 'not_found' });
    await expect(plesk.updateDatabaseUserPassword(REF, 99, 'Clave-Segura-1')).rejects.toMatchObject({ kind: 'not_found' });
    expect(writes(fake.calls)).toHaveLength(0);
    await plesk.deleteDatabase(REF, 21);
    expect(writes(fake.calls).map(c => `${c.method} ${c.url.pathname}`)).toEqual(['DELETE /api/v2/databases/21']);
    expect(await plesk.createDatabase(REF, { name: 'tienda', type: 'mysql' })).toEqual({ id: 22 });
    expect(JSON.parse(fake.calls.at(-1)!.body)).toEqual({ name: 'tienda', type: 'mysql', parent_domain: { name: REF.domain }, server_id: 1 });
  });

  it('FTP: listar por dominio, no borrar lo ajeno', async () => {
    const { plesk, fake } = client();
    expect(await plesk.listFtpUsers(REF)).toEqual([{ login: 'espiga_ftp', home: '/httpdocs', quotaMb: null }]);
    await expect(plesk.deleteFtpUser(REF, 'root')).rejects.toMatchObject({ kind: 'not_found' });
    expect(writes(fake.calls)).toHaveLength(0);
    await plesk.updateFtpUser(REF, 'espiga_ftp', { password: 'Clave-Segura-1' });
    expect(fake.calls.at(-1)!.url.pathname).toBe('/api/v2/ftpusers/espiga_ftp');
  });

  it('subdominios: borra por id y solo si es de la suscripción', async () => {
    const { plesk, fake } = client();
    expect(await plesk.listSubdomains(REF)).toEqual([{ name: 'tienda.panaderia-espiga-demo.es', documentRoot: '/tienda.panaderia-espiga-demo.es' }]);
    await expect(plesk.deleteSubdomain(REF, 'tienda.otro-sitio.es')).rejects.toMatchObject({ kind: 'not_found' });
    await plesk.deleteSubdomain(REF, 'tienda.panaderia-espiga-demo.es');
    expect(fake.calls.at(-1)!.body).toContain('<del><filter><id>5</id></filter></del>');
  });

  it("Let's Encrypt: solo dominios de la suscripción, parámetros como array", async () => {
    const { plesk, fake } = client();
    await expect(plesk.issueLetsEncrypt(REF, { domains: ['otro-sitio.es'], email: 'a@b.es', includeWww: true })).rejects.toMatchObject({ kind: 'not_found' });
    await plesk.issueLetsEncrypt(REF, { domains: [REF.domain, 'espiga.com'], email: 'a@b.es', includeWww: true });
    const call = fake.calls.find(c => c.url.pathname === '/api/v2/cli/extension/call')!;
    expect(JSON.parse(call.body).params).toEqual(['--exec', 'letsencrypt', 'cli.php', '-d', REF.domain, '-d', `www.${REF.domain}`, '-d', 'espiga.com', '-d', 'www.espiga.com', '-m', 'a@b.es']);
  });

  it('PHP: versiones disponibles y cambio al manejador del mismo tipo (FPM)', async () => {
    const { plesk, fake } = client();
    const php = await plesk.getPhpSettings(REF);
    expect(php).toMatchObject({ version: '8.2', available: ['7.4', '8.2', '8.3'], memoryLimit: '256M', maxExecutionTime: 60 });
    await plesk.updatePhpSettings(REF, { version: '8.3', memoryLimit: '512M' });
    const set = fake.calls.find(c => c.body.includes('<webspace><set>'))!.body;
    expect(set).toContain('<value>plesk-php83-fpm</value>');
    expect(set).toContain('<setting><name>memory_limit</name><value>512M</value></setting>');
    expect(set).toContain('<filter><id>12</id></filter>');
    await expect(plesk.updatePhpSettings(REF, { version: '5.6' })).rejects.toMatchObject({ kind: 'api_error' });
  });

  it('WordPress: lista por WP Toolkit; no actualiza una instancia ajena', async () => {
    const { plesk } = client();
    expect(await plesk.listWordPress(REF)).toEqual([{ id: 4, url: 'https://panaderia-espiga-demo.es', path: '/httpdocs', version: '6.6.2', updateAvailable: true, pluginsWithUpdates: 0, themesWithUpdates: 0 }]);
    await expect(plesk.updateWordPress(REF, 77)).rejects.toMatchObject({ kind: 'not_found' });
  });

  it('restaurar una copia no se hace desde el panel', async () => {
    const { plesk } = client();
    await expect(plesk.restoreBackup()).rejects.toMatchObject({ kind: 'unsupported' });
  });

  it('consumo con desglose y límites', async () => {
    const { plesk } = client();
    const u = await plesk.usage(REF);
    expect(u.breakdown.find(b => b.key === 'web')!.usedMb).toBe(1024);
    expect(u.resources.find(r => r.key === 'mailboxes')).toEqual({ key: 'mailboxes', used: 2, limit: 50 });
  });

  it('errores HTTP y de red; registros sin dominios ni clave', async () => {
    const denied = client(true, fakePlesk({ failStatus: 401 }));
    await expect(denied.plesk.listFtpUsers(REF)).rejects.toMatchObject({ kind: 'client_error' });
    const { plesk, fake } = client();
    await plesk.listMailboxes(REF);
    await plesk.listDatabases(REF);
    const logged = JSON.stringify(fake.logs);
    expect(logged).not.toContain(REF.domain);
    expect(logged).not.toContain('info@');
    expect(logged).not.toContain(SERVER.apiKey);
    expect(fake.logs.length).toBeGreaterThan(0);
  });

  it('tiempo agotado', async () => {
    const fake = fakePlesk({ hang: true });
    const { PleskTransport } = await import('./plesk-transport');
    const t = new PleskTransport({ server: SERVER, fetchImpl: fake.fetchImpl, timeoutMs: 20 });
    await expect(t.xml('<packet/>', { action: 'x', operator: 'x' })).rejects.toMatchObject({ kind: 'timeout' });
  });
});

describe('DNS de Plesk', () => {
  const dns = (writeEnabled = true) => {
    const fake = fakePlesk();
    return { fake, d: new PleskDns({ servers: [SERVER], writeEnabled, fetchImpl: fake.fetchImpl }) };
  };
  it('registros relativos a la zona; NS del ápice de solo lectura; sin SOA', async () => {
    const { d } = dns();
    const r = await d.listRecords(REF.domain);
    expect(r.map(x => `${x.type} ${x.host} ${x.value}`)).toEqual(['NS @ ns1.cloudinhosting.com', 'A @ 192.0.2.13', `MX @ mail.${REF.domain}`, `CNAME www ${REF.domain}`]);
    expect(r[0]!.readOnly).toBe(true);
    expect(r.find(x => x.type === 'MX')!.priority).toBe(10);
    expect(relativeHost('www.a.es.', 'a.es')).toBe('www');
    expect(toPleskRecord({ type: 'MX', host: '@', value: 'mx.a.es', ttl: 3600, priority: 5 }, 'a.es')).toEqual({ type: 'MX', host: 'a.es.', value: 'mx.a.es.', opt: '5', ttl: 3600 });
    expect(toPleskRecord({ type: 'SRV', host: '_sip._tls', value: '1 443 sip.example.net', ttl: 3600, priority: 100 }, 'a.es')).toMatchObject({ host: '_sip._tls.a.es.', value: 'sip.example.net.', opt: '100 1 443' });
  });
  it('no borra un registro de otra zona (los ids son de todo el servidor) ni los NS', async () => {
    const { d, fake } = dns();
    await expect(d.deleteRecord(REF.domain, '999')).rejects.toMatchObject({ kind: 'not_found' });
    await expect(d.deleteRecord(REF.domain, '100')).rejects.toMatchObject({ kind: 'not_found' });
    expect(fake.calls.some(c => c.method === 'DELETE')).toBe(false);
  });
  it('cambiar = alta del nuevo y después baja del viejo', async () => {
    const { d, fake } = dns();
    await d.updateRecord(REF.domain, '101', { type: 'A', host: '@', value: '192.0.2.99', ttl: 3600 });
    const w = fake.calls.filter(c => c.method !== 'GET').map(c => `${c.method} ${c.url.pathname}`);
    expect(w).toEqual(['POST /api/v2/dns/records', 'DELETE /api/v2/dns/records/101']);
  });
  it('zona en ningún servidor: not_found; escrituras apagadas: no llama', async () => {
    await expect(dns().d.listRecords('otra-zona.es')).rejects.toMatchObject({ kind: 'not_found' });
    await expect(dns().d.listRecords('x.es/../../api')).rejects.toMatchObject({ kind: 'not_found' });
    const { d, fake } = dns(false);
    await expect(d.addRecord(REF.domain, { type: 'TXT', host: '@', value: 'x', ttl: 300 })).rejects.toMatchObject({ kind: 'writes_disabled' });
    expect(fake.calls).toHaveLength(0);
    expect(d.capabilities).toEqual(['records', 'reset']);
  });
});
