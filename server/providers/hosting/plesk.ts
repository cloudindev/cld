import { z } from 'zod';
import { notConfiguredProvider } from '../stub';
import type { HostingProvider } from './types';

/**
 * Cliente real de Plesk (varios servidores). ESTADO: esqueleto. Se ha preparado la configuración y la
 * lista blanca de la CLI; las llamadas HTTP las implementa el agente de Web Cloud (docs/panel/areas.md).
 *
 * Configuración: PLESK_SERVERS es un JSON con un objeto por servidor de WHMCS:
 *   [{ "id": 3, "host": "s3.cloudinhosting.com", "apiKey": "…", "port": 8443 }]
 * `id` es el `serverid` de WHMCS, así que el servicio de WHMCS dice a qué servidor ir.
 * La clave es de administrador: jamás sale del servidor, y por eso toda operación se limita en el
 * adaptador a la suscripción del servicio del cliente.
 */

export const pleskServerSchema = z.object({
  id: z.number().int().positive(),
  host: z.string().min(3).regex(/^[a-z0-9.-]+$/i, 'host no válido'),
  apiKey: z.string().min(8),
  port: z.number().int().positive().default(8443),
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
  return result.data;
}

/**
 * Utilidades de la CLI de Plesk que el panel puede llamar (por `/api/v2/cli/<utilidad>/call`) y, para
 * cada una, las opciones permitidas. Cualquier otra utilidad u opción se rechaza ANTES de llamar.
 */
export const PLESK_CLI_ALLOWLIST: Readonly<Record<string, readonly string[]>> = {
  'wp-toolkit': ['--list', '--info', '--install', '--update', '--update-all', '-domain-name', '-path', '-instance-id', '-format'],
  extension: ['--exec'],
  site: ['--info', '-hst_type', '-www-root'],
  subscription: ['--info', '--webspace-off', '--webspace-on'],
  mail: ['--info', '--update', '-mbox_quota', '-forwarding', '-forwarding-addresses'],
  spamassassin: ['--update', '--info', '-status', '-hits', '-action'],
  pleskbackup: ['--domains-name', '--output-file', '--only-hosting', '--only-mail'],
  pleskrestore: ['--restore', '-level', '-filter'],
  phphandler: ['--list'],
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
 */
export function buildPleskCliCall(utility: string, params: readonly string[]): { utility: string; body: { params: string[] } } {
  const allowedOptions = PLESK_CLI_ALLOWLIST[utility];
  if (!allowedOptions) throw new PleskCliRejected(`utilidad «${utility}» fuera de la lista blanca`);
  for (const p of params) {
    if (!safeArg.test(p)) throw new PleskCliRejected('parámetro con caracteres no permitidos');
    if (p.startsWith('-') && !allowedOptions.includes(p)) throw new PleskCliRejected(`opción «${p}» no permitida para ${utility}`);
  }
  // `extension --exec` solo para letsencrypt (emitir certificados), nunca para otra extensión.
  if (utility === 'extension' && params[1] !== 'letsencrypt') throw new PleskCliRejected('extension --exec solo admite letsencrypt');
  return { utility, body: { params: [...params] } };
}

/** Cliente real. Hasta que exista, cada método responde «no configurado». */
export function createPleskHosting(options: { servers: PleskServer[]; writeEnabled: boolean }): HostingProvider {
  const why = options.servers.length === 0 ? 'faltan PLESK_SERVERS' : 'cliente HTTP de Plesk pendiente de implementar';
  return notConfiguredProvider<HostingProvider>('plesk', { name: 'plesk', writeEnabled: options.writeEnabled }, why);
}
