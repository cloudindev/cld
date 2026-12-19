import { z } from 'zod';

/**
 * Configuración de los servidores Plesk y lista blanca de la CLI (sin E/S; probado en plesk.test.ts).
 *
 * PLESK_SERVERS es un JSON con un objeto por servidor de WHMCS:
 *   [{ "id": 3, "host": "s3.cloudinhosting.com", "apiKey": "…", "port": 8443, "hostnames": ["plesk03.cloudin.pro"] }]
 *  - `id` es el `serverid` de WHMCS: el servicio de WHMCS dice a qué servidor ir.
 *  - `hostnames` (opcional) son otros nombres con los que WHMCS guarda ese servidor (`serverhostname`).
 *    Si el id no está en la lista (p. ej. un servidor dado de alta de nuevo en WHMCS), se busca por nombre.
 * La clave es de administrador: jamás sale del servidor, y por eso toda operación se limita en el
 * adaptador a la suscripción del servicio del cliente.
 */

const hostname = z.string().min(3).max(253).regex(/^[a-z0-9.-]+$/i, 'host no válido');

export const pleskServerSchema = z.object({
  id: z.number().int().positive(),
  host: hostname,
  apiKey: z.string().min(8),
  port: z.number().int().positive().default(8443),
  hostnames: z.array(hostname).optional(),
});

export type PleskServer = z.infer<typeof pleskServerSchema>;

/** Lee PLESK_SERVERS. Devuelve [] si no hay; lanza si el JSON no es válido (sin mostrar su contenido). */
export function parsePleskServers(raw: string | undefined): PleskServer[] {
  if (!raw || raw.trim() === '') return [];
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new Error('PLESK_SERVERS no es un JSON válido');
  }
  const result = z.array(pleskServerSchema).safeParse(parsed);
  if (!result.success) throw new Error(`PLESK_SERVERS no válido: ${result.error.issues.map(i => i.path.join('.')).join(', ')}`);
  const ids = new Set<number>();
  for (const s of result.data) {
    if (ids.has(s.id)) throw new Error('PLESK_SERVERS no válido: id repetido');
    ids.add(s.id);
  }
  return result.data;
}

/**
 * Servidor de un servicio de WHMCS: primero por `serverid`; si no está, por el nombre del servidor que
 * guarda WHMCS (comparado con `host` y `hostnames`). Null si no hay ninguno: el panel dice «no disponible».
 */
export function findPleskServer(servers: readonly PleskServer[], serverId: number, serverHostname?: string | null): PleskServer | null {
  const byId = servers.find(s => s.id === serverId);
  if (byId) return byId;
  const h = serverHostname?.trim().toLowerCase().replace(/\.$/, '');
  if (!h) return null;
  return servers.find(s => s.host.toLowerCase() === h || (s.hostnames ?? []).some(x => x.toLowerCase() === h)) ?? null;
}

/**
 * Utilidades de la CLI de Plesk que el panel puede llamar (por `/api/v2/cli/<utilidad>/call`) y, para
 * cada una, las opciones permitidas. Cualquier otra utilidad u opción se rechaza ANTES de llamar.
 * (2026-12-19: fuera `pleskrestore`; restaurar una copia se pide por ticket. Dentro `dns --reset`.)
 */
export const PLESK_CLI_ALLOWLIST: Readonly<Record<string, readonly string[]>> = {
  // Se mantiene por compatibilidad; el cliente llama a WP Toolkit con `extension --exec wp-toolkit`.
  'wp-toolkit': ['--list', '--info', '--install', '--update', '--update-all', '-domain-name', '-path', '-instance-id', '-format'],
  extension: ['--exec'],
  site: ['--info', '-hst_type', '-www-root'],
  subscription: ['--info', '--webspace-off', '--webspace-on'],
  mail: ['--info', '--update', '-mbox_quota', '-forwarding', '-forwarding-addresses'],
  spamassassin: ['--update', '--info', '-status', '-hits', '-action'],
  pleskbackup: ['--domains-name', '--output-file', '--only-hosting', '--only-mail'],
  dns: ['--reset', '-ip'],
  phphandler: ['--list'],
};

/**
 * `extension --exec <extensión> …`: solo estas extensiones y, para cada una, estas opciones.
 *  - letsencrypt: `extension --exec letsencrypt cli.php -d <dominio> [-d www.<dominio>] -m <email>`
 *    (docs de la extensión Let's Encrypt de Plesk, «Using CLI»).
 *  - wp-toolkit: `plesk ext wp-toolkit …` (docs de WP Toolkit, «Using the CLI»).
 */
export const PLESK_EXTENSION_EXEC_ALLOWLIST: Readonly<Record<string, readonly string[]>> = {
  letsencrypt: ['-d', '-m'],
  'wp-toolkit': ['--list', '--info', '--install', '--update', '-domain-name', '-path', '-instance-id', '-format', '-admin-login', '-admin-password', '-admin-email', '-site-title', '-locale'],
};

/** Valor de un argumento: sin saltos de línea ni caracteres de control, y de longitud acotada. */
const safeArg = /^[^\u0000-\u001f\u007f]{1,512}$/;

export class PleskCliRejected extends Error {
  constructor(reason: string) {
    super(`llamada CLI de Plesk rechazada: ${reason}`);
    this.name = 'PleskCliRejected';
  }
}

/**
 * Valida una llamada a la CLI y devuelve el cuerpo JSON para `/api/v2/cli/<utilidad>/call`
 * (`{ params: [...] }`). Los parámetros van SIEMPRE como array: Plesk no los pasa por un shell.
 * Un valor que empiece por «-» cuenta como opción: así un dato del cliente nunca se cuela como opción.
 */
export function buildPleskCliCall(utility: string, params: readonly string[]): { utility: string; body: { params: string[] } } {
  const base = PLESK_CLI_ALLOWLIST[utility];
  if (!base) throw new PleskCliRejected(`utilidad «${utility}» fuera de la lista blanca`);
  let allowedOptions: readonly string[] = base;
  if (utility === 'extension') {
    const ext = params[1] ?? '';
    const extOptions = params[0] === '--exec' ? PLESK_EXTENSION_EXEC_ALLOWLIST[ext] : undefined;
    if (!extOptions) throw new PleskCliRejected('extension --exec solo admite letsencrypt y wp-toolkit');
    if (ext === 'letsencrypt' && params[2] !== 'cli.php') throw new PleskCliRejected('letsencrypt solo admite cli.php');
    allowedOptions = [...base, ...extOptions];
  }
  for (const p of params) {
    if (!safeArg.test(p)) throw new PleskCliRejected('parámetro con caracteres no permitidos');
    if (p.startsWith('-') && !allowedOptions.includes(p)) throw new PleskCliRejected(`opción «${p}» no permitida para ${utility}`);
  }
  return { utility, body: { params: [...params] } };
}
