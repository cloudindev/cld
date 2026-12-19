import { Resolver } from 'node:dns/promises';
import { unsupported } from '../errors';
import { encodeRecordKey } from './names';
import type { DnsCapability, DnsProvider, DnsRecord, MailForward, WebRedirect } from './types';

/**
 * Consultas al DNS PÚBLICO (resolvers fijos 1.1.1.1 y 8.8.8.8), sin credenciales:
 *  - `lookupNameservers`: los NS reales de un dominio (WHMCS puede tener guardados otros);
 *  - `PublicDns`: la zona «externa» (Cloudflare, Google…) en SOLO LECTURA. No se puede listar una zona
 *    entera por DNS, así que se consultan los nombres habituales (apex, www, mail, _dmarc, autodiscover…).
 */

export const EXTERNAL_DNS_CAPABILITIES: readonly DnsCapability[] = ['records'];

/** Interfaz mínima del resolver (para las pruebas). */
export interface MiniResolver {
  resolveNs(name: string): Promise<string[]>;
  resolve4(name: string, options: { ttl: true }): Promise<{ address: string; ttl: number }[]>;
  resolve6(name: string, options: { ttl: true }): Promise<{ address: string; ttl: number }[]>;
  resolveCname(name: string): Promise<string[]>;
  resolveMx(name: string): Promise<{ exchange: string; priority: number }[]>;
  resolveTxt(name: string): Promise<string[][]>;
  resolveCaa(name: string): Promise<{ critical: number; issue?: string; issuewild?: string; iodef?: string }[]>;
  resolveSrv(name: string): Promise<{ name: string; port: number; priority: number; weight: number }[]>;
}

export function defaultResolver(): MiniResolver {
  const r = new Resolver({ timeout: 2500, tries: 1 });
  r.setServers(['1.1.1.1', '8.8.8.8']);
  return r as unknown as MiniResolver;
}

const DOMAIN_RE = /^(?=.{3,253}$)([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z0-9-]{2,63}$/;

/** NS públicos del dominio (minúsculas, sin punto final). [] si no se pueden leer. */
export async function lookupNameservers(domain: string, resolver: MiniResolver = defaultResolver()): Promise<string[]> {
  const name = domain.trim().toLowerCase();
  if (!DOMAIN_RE.test(name)) return [];
  try {
    return (await resolver.resolveNs(name)).map(n => n.toLowerCase().replace(/\.$/, '')).sort();
  } catch {
    return [];
  }
}

async function quiet<T>(p: Promise<T>, empty: T): Promise<T> {
  try {
    return await p;
  } catch {
    return empty;
  }
}

/** Lo que se consulta en una zona externa. */
const HOSTS = ['@', 'www', 'mail', 'ftp', 'webmail', 'autodiscover', 'autoconfig'] as const;
const SRV_NAMES = ['_autodiscover._tcp', '_sip._tls', '_sipfederationtls._tcp'] as const;

export class PublicDns implements DnsProvider {
  readonly kind = 'external' as const;
  readonly readOnly = true;
  readonly writeEnabled = false;
  readonly capabilities = EXTERNAL_DNS_CAPABILITIES;

  constructor(private readonly resolver: MiniResolver = defaultResolver()) {}

  async listRecords(zone: string): Promise<DnsRecord[]> {
    const z = zone.trim().toLowerCase();
    if (!DOMAIN_RE.test(z)) return [];
    const out: DnsRecord[] = [];
    const push = (type: DnsRecord['type'], host: string, value: string, ttl = 3600, priority: number | null = null) =>
      out.push({ id: encodeRecordKey({ t: type, h: host, v: value }), type, host, value, ttl, priority, readOnly: true });
    const fq = (h: string) => (h === '@' ? z : `${h}.${z}`);
    const r = this.resolver;

    const [ns, mx, txt, caa, dmarc] = await Promise.all([
      quiet(r.resolveNs(z), []),
      quiet(r.resolveMx(z), []),
      quiet(r.resolveTxt(z), []),
      quiet(r.resolveCaa(z), []),
      quiet(r.resolveTxt(`_dmarc.${z}`), []),
    ]);
    for (const n of ns) push('NS', '@', n.replace(/\.$/, ''));
    for (const m of mx) push('MX', '@', m.exchange.replace(/\.$/, ''), 3600, m.priority);
    for (const t of txt) push('TXT', '@', t.join(''));
    for (const c of caa) {
      const [tag, value] = c.issue !== undefined ? ['issue', c.issue] : c.issuewild !== undefined ? ['issuewild', c.issuewild] : ['iodef', c.iodef ?? ''];
      push('CAA', '@', `${c.critical} ${tag} "${value}"`);
    }
    for (const t of dmarc) push('TXT', '_dmarc', t.join(''));

    await Promise.all(HOSTS.map(async h => {
      const cname = h === '@' ? [] : await quiet(r.resolveCname(fq(h)), []);
      if (cname.length > 0) {
        for (const c of cname) push('CNAME', h, c.replace(/\.$/, ''));
        return;
      }
      const [a, aaaa] = await Promise.all([quiet(r.resolve4(fq(h), { ttl: true }), []), quiet(r.resolve6(fq(h), { ttl: true }), [])]);
      for (const x of a) push('A', h, x.address, x.ttl);
      for (const x of aaaa) push('AAAA', h, x.address, x.ttl);
    }));
    await Promise.all(SRV_NAMES.map(async h => {
      for (const s of await quiet(r.resolveSrv(`${h}.${z}`), [])) push('SRV', h, `${s.weight} ${s.port} ${s.name.replace(/\.$/, '')}`, 3600, s.priority);
    }));
    const order: Record<string, number> = { NS: 0, A: 1, AAAA: 2, CNAME: 3, MX: 4, TXT: 5, SRV: 6, CAA: 7 };
    return out.sort((a, b) => (order[a.type] ?? 9) - (order[b.type] ?? 9) || a.host.localeCompare(b.host));
  }

  async addRecord(): Promise<{ id: string }> {
    throw unsupported('dns', 'addRecord');
  }

  async updateRecord(): Promise<void> {
    throw unsupported('dns', 'updateRecord');
  }

  async deleteRecord(): Promise<void> {
    throw unsupported('dns', 'deleteRecord');
  }

  async resetZone(): Promise<void> {
    throw unsupported('dns', 'resetZone');
  }

  async listWebRedirects(): Promise<WebRedirect[]> {
    throw unsupported('dns', 'listWebRedirects');
  }

  async addWebRedirect(): Promise<{ id: string }> {
    throw unsupported('dns', 'addWebRedirect');
  }

  async deleteWebRedirect(): Promise<void> {
    throw unsupported('dns', 'deleteWebRedirect');
  }

  async listMailForwards(): Promise<MailForward[]> {
    throw unsupported('dns', 'listMailForwards');
  }

  async addMailForward(): Promise<{ id: string }> {
    throw unsupported('dns', 'addMailForward');
  }

  async deleteMailForward(): Promise<void> {
    throw unsupported('dns', 'deleteMailForward');
  }
}
