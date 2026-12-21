import 'server-only';
import { env, isMocked, type ServerEnv } from '../env';
import { log } from '../log';
import { HttpBilling } from './billing/http';
import { MockBilling } from './billing/mock';
import type { Billing, Domain } from './billing/types';
import { createRealDns } from './dns/real';
import { MockDns } from './dns/mock';
import { resolveDnsKind, type DnsResolution } from './dns/resolve';
import type { DnsKind, DnsProvider } from './dns/types';
import { createPleskDns, createPleskHosting, parsePleskServers } from './hosting/plesk';
import { MockHosting } from './hosting/mock';
import type { HostingProvider } from './hosting/types';
import { createStripePayments } from './payment/stripe';
import { MockPayments } from './payment/mock';
import type { PaymentProvider } from './payment/types';
import { createDinahostingRegistrar } from './registrar/dinahosting';
import { createDonDominioRegistrar } from './registrar/dondominio';
import { MockRegistrar } from './registrar/mock';
import { INACTIVE_DOMAIN_MESSAGE, registrarFromWhmcs, UNKNOWN_REGISTRAR_MESSAGE, type RegistrarResolution } from './registrar/resolve';
import { isManageableDomainStatus } from '../guards/ownership-core';
import { createWhmcsModuleRegistrar } from './registrar/whmcs-module';
import type { RegistrarProvider } from './registrar/types';
import { notConfiguredProvider } from './stub';
import { cachedInfra } from './infra/config';
import type { InfraProvider } from './infra/types';

/**
 * REGISTRO DE PROVEEDORES: el ÚNICO sitio donde se construyen clientes de WHMCS, Plesk, registradores,
 * DNS y pagos. Nada fuera de `server/providers/` importa un `http.ts`, un `mock.ts` ni un `fetch` a un
 * proveedor: se llama a estas funciones.
 *
 * Interruptores (variables de entorno, ver server/env.ts y README):
 *  - USE_MOCK_PROVIDERS=true → todos simulados; MOCK_WHMCS / MOCK_PLESK / MOCK_DONDOMINIO /
 *    MOCK_DINAHOSTING / MOCK_STRIPE fuerzan uno concreto en un sentido u otro.
 *  - WHMCS_WRITE_ENABLED, PLESK_WRITE_ENABLED, REGISTRAR_WRITE_ENABLED: escrituras reales (apagadas).
 *  - En modo simulado las escrituras están permitidas (son en memoria) salvo MOCK_WRITES_DISABLED=true,
 *    que sirve para probar la pantalla «todavía no disponible».
 *
 * Los simulados guardan su estado en `globalThis` para que sobreviva a la recarga en caliente y sea el
 * mismo en todas las peticiones de un proceso.
 */

interface Registry {
  key: string;
  billing?: Billing;
  hosting?: HostingProvider;
  registrars: Partial<Record<'dondominio' | 'dinahosting', RegistrarProvider>>;
  dns: Partial<Record<DnsKind, DnsProvider>>;
  payments?: PaymentProvider;
}

const g = globalThis as unknown as { __cloudinProviders?: Registry };

function mockWrites(): boolean {
  return process.env.MOCK_WRITES_DISABLED !== 'true' && process.env.MOCK_WRITES_DISABLED !== '1';
}

/** La clave cambia si cambian los interruptores (p. ej. entre pruebas): entonces se reconstruye todo. */
function registry(): Registry {
  const e = env();
  const key = JSON.stringify([
    isMocked('whmcs', e), isMocked('plesk', e), isMocked('dondominio', e), isMocked('dinahosting', e), isMocked('stripe', e),
    e.WHMCS_WRITE_ENABLED, e.WHMCS_TICKETS_WRITE_ENABLED, e.PLESK_WRITE_ENABLED, e.REGISTRAR_WRITE_ENABLED, mockWrites(),
  ]);
  if (!g.__cloudinProviders || g.__cloudinProviders.key !== key) g.__cloudinProviders = { key, registrars: {}, dns: {} };
  return g.__cloudinProviders;
}

// ─── Billing (WHMCS) ────────────────────────────────────────────────────────

export function billing(): Billing {
  const r = registry();
  if (!r.billing) r.billing = buildBilling(env());
  return r.billing;
}

function buildBilling(e: ServerEnv): Billing {
  if (isMocked('whmcs', e)) return new MockBilling({ writeEnabled: mockWrites() });
  if (!e.WHMCS_API_URL || !e.WHMCS_IDENTIFIER || !e.WHMCS_SECRET) {
    return notConfiguredProvider<Billing>('whmcs', { source: 'whmcs', writeEnabled: false, ticketWritesEnabled: false }, 'faltan WHMCS_API_URL / WHMCS_IDENTIFIER / WHMCS_SECRET');
  }
  // En Vercel (sin IP fija) todo va por el reenviador. En local se puede llamar directo (IP en lista blanca)
  // dejando WHMCS_PROXY_URL vacío o con WHMCS_DIRECT=true.
  const useProxy = !!e.WHMCS_PROXY_URL && process.env.WHMCS_DIRECT !== 'true';
  return new HttpBilling({
    apiUrl: e.WHMCS_API_URL,
    identifier: e.WHMCS_IDENTIFIER,
    secret: e.WHMCS_SECRET,
    proxyUrl: useProxy ? e.WHMCS_PROXY_URL : undefined,
    proxyToken: useProxy ? e.WHMCS_PROXY_TOKEN : undefined,
    writeEnabled: e.WHMCS_WRITE_ENABLED,
    ticketWritesEnabled: e.WHMCS_TICKETS_WRITE_ENABLED,
    clientAreaUrl: e.WHMCS_CLIENT_AREA_URL,
    logger: {
      info: f => log.info('whmcs.call', { ...f }),
      warn: f => log.warn('whmcs.call', { ...f }),
      error: f => log.error('whmcs.call', { ...f }),
    },
  });
}

// ─── HostingProvider (Plesk) ────────────────────────────────────────────────

export function hosting(): HostingProvider {
  const r = registry();
  if (!r.hosting) {
    const e = env();
    if (isMocked('plesk', e)) r.hosting = new MockHosting({ writeEnabled: mockWrites() });
    else r.hosting = createPleskHosting({ servers: pleskServers(e), writeEnabled: e.PLESK_WRITE_ENABLED, logger: pleskLogger });
  }
  return r.hosting;
}

// Área webcloud (2026-12-19): servidores y registro comunes al alojamiento y al DNS de Plesk.
function pleskServers(e: ServerEnv): ReturnType<typeof parsePleskServers> {
  try {
    return parsePleskServers(e.PLESK_SERVERS);
  } catch (error) {
    log.error('plesk.config', { message: error instanceof Error ? error.message : 'error' });
    return [];
  }
}

const pleskLogger = {
  info: (f: Record<string, unknown>) => log.info('plesk.call', f),
  warn: (f: Record<string, unknown>) => log.warn('plesk.call', f),
};

// ─── RegistrarProvider ──────────────────────────────────────────────────────

/** Proveedor de registrador por nombre (DonDominio o dinahosting). */
export function registrar(name: 'dondominio' | 'dinahosting'): RegistrarProvider {
  const r = registry();
  const cached = r.registrars[name];
  if (cached) return cached;
  const e = env();
  let provider: RegistrarProvider;
  if (isMocked(name, e)) provider = new MockRegistrar(name, { writeEnabled: mockWrites() });
  else if (name === 'dondominio') provider = createDonDominioRegistrar({ configured: !!(e.DONDOMINIO_API_USER && e.DONDOMINIO_API_PASSWORD), writeEnabled: e.REGISTRAR_WRITE_ENABLED });
  else provider = createDinahostingRegistrar({ configured: !!(e.DINAHOSTING_USER && e.DINAHOSTING_PASSWORD), writeEnabled: e.REGISTRAR_WRITE_ENABLED });
  r.registrars[name] = provider;
  return provider;
}

/** El registrador para registrar o transferir dominios NUEVOS: siempre DonDominio. */
export function newDomainRegistrar(): RegistrarProvider {
  return registrar('dondominio');
}

/**
 * Qué registrador gestiona un dominio YA COMPROBADO como del cliente (pasa antes por requireOwnedDomain).
 * 1) el registrador de WHMCS; 2) si no tiene, se busca en las cuentas de DonDominio y dinahosting;
 * 3) si no aparece, `unknown` (solo lectura + ticket).
 */
export async function resolveRegistrar(domain: Domain): Promise<RegistrarResolution> {
  const fromWhmcs = registrarFromWhmcs(domain.registrar);
  if (fromWhmcs) return { kind: 'provider', name: fromWhmcs, source: 'whmcs' };
  for (const name of ['dondominio', 'dinahosting'] as const) {
    try {
      if (await registrar(name).hasDomain(domain.domain)) return { kind: 'provider', name, source: 'discovered' };
    } catch {
      // No configurado o caído: se sigue con el siguiente; no es un error para el cliente.
    }
  }
  return { kind: 'unknown', message: UNKNOWN_REGISTRAR_MESSAGE };
}

/** Proveedor ya instanciado para un dominio del cliente, o null si el registrador es desconocido. */
export async function registrarFor(domain: Domain): Promise<{ provider: RegistrarProvider | null; resolution: RegistrarResolution }> {
  // Dominio pendiente, cancelado, transferido o caducado: nunca se llama al registrador (ni para descubrirlo).
  if (!isManageableDomainStatus(domain.status)) return { provider: null, resolution: { kind: 'unknown', message: INACTIVE_DOMAIN_MESSAGE } };
  const resolution = await resolveRegistrar(domain);
  if (resolution.kind === 'unknown') return { provider: null, resolution };
  if (resolution.name === 'whmcs-registrar') {
    const e = env();
    const writeEnabled = isMocked('whmcs', e) ? mockWrites() : e.REGISTRAR_WRITE_ENABLED && e.WHMCS_WRITE_ENABLED;
    return { provider: createWhmcsModuleRegistrar(billing(), domain, { writeEnabled }), resolution };
  }
  return { provider: registrar(resolution.name), resolution };
}

// ─── DnsProvider ────────────────────────────────────────────────────────────

/** Proveedor DNS por tipo. */
export function dns(kind: DnsKind): DnsProvider {
  const r = registry();
  const cached = r.dns[kind];
  if (cached) return cached;
  const e = env();
  const mocked = kind === 'plesk' ? isMocked('plesk', e) : kind === 'dondominio' ? isMocked('dondominio', e) : kind === 'dinahosting' ? isMocked('dinahosting', e) : e.USE_MOCK_PROVIDERS;
  const writeEnabled = kind === 'plesk' ? e.PLESK_WRITE_ENABLED : e.REGISTRAR_WRITE_ENABLED;
  // La zona en Plesk la sirve el cliente del área webcloud (hosting/plesk-dns.ts); el resto, dns/real.ts.
  const provider = mocked
    ? new MockDns(kind, { writeEnabled: mockWrites() })
    : kind === 'plesk'
      ? createPleskDns({ servers: pleskServers(e), writeEnabled, logger: pleskLogger })
      : createRealDns(kind, { writeEnabled, why: 'cliente DNS pendiente de implementar' });
  r.dns[kind] = provider;
  return provider;
}

/**
 * Proveedor de la zona de un dominio del cliente según sus servidores DNS. Si WHMCS no tiene los NS
 * guardados se usan los del registrador (si se conoce). El agente de Dominios puede sustituir los NS
 * por una consulta DNS pública.
 */
export async function dnsFor(domain: Domain): Promise<{ provider: DnsProvider; resolution: DnsResolution; nameservers: string[] }> {
  // Dominio no activo: zona en «solo lectura» sin consultar a nadie (ver `isManageableDomainStatus`).
  if (!isManageableDomainStatus(domain.status)) return { provider: dns('external'), resolution: { kind: 'external', reason: 'inactive' }, nameservers: domain.nameservers };
  let nameservers = domain.nameservers;
  if (nameservers.length === 0) {
    const { provider } = await registrarFor(domain).catch(() => ({ provider: null }));
    if (provider) nameservers = await provider.getNameservers(domain.domain).catch(() => []);
  }
  const resolution = resolveDnsKind(nameservers);
  return { provider: dns(resolution.kind), resolution, nameservers };
}

// ─── PaymentProvider (Stripe) ───────────────────────────────────────────────

export function payments(): PaymentProvider {
  const r = registry();
  if (!r.payments) {
    const e = env();
    r.payments = isMocked('stripe', e) ? new MockPayments() : createStripePayments({ configured: !!e.STRIPE_SECRET_KEY });
  }
  return r.payments;
}

// ─── InfraProvider (VPS y dedicados; área «baremetal») ─────────────────────

/**
 * Proveedor de infraestructura de VPS y dedicados: INFRA_PROVIDER = none (por defecto) | mock.
 * Configuración y caché propias en `infra/config.ts`. Con `none`, toda gestión es un ticket.
 */
export function infra(): InfraProvider {
  return cachedInfra();
}

// ─── estado (para el README y una futura página interna) ───────────────────

export interface ProviderStatus {
  name: string;
  mode: 'mock' | 'real' | 'not-configured';
  writes: boolean;
}

export function providerStatus(): ProviderStatus[] {
  const e = env();
  const real = (configured: boolean): ProviderStatus['mode'] => (configured ? 'real' : 'not-configured');
  return [
    { name: 'whmcs', mode: isMocked('whmcs', e) ? 'mock' : real(!!(e.WHMCS_API_URL && e.WHMCS_IDENTIFIER && e.WHMCS_SECRET)), writes: isMocked('whmcs', e) ? mockWrites() : e.WHMCS_WRITE_ENABLED },
    { name: 'plesk', mode: isMocked('plesk', e) ? 'mock' : real(!!e.PLESK_SERVERS), writes: isMocked('plesk', e) ? mockWrites() : e.PLESK_WRITE_ENABLED },
    { name: 'dondominio', mode: isMocked('dondominio', e) ? 'mock' : real(!!e.DONDOMINIO_API_USER), writes: isMocked('dondominio', e) ? mockWrites() : e.REGISTRAR_WRITE_ENABLED },
    { name: 'dinahosting', mode: isMocked('dinahosting', e) ? 'mock' : real(!!e.DINAHOSTING_USER), writes: isMocked('dinahosting', e) ? mockWrites() : e.REGISTRAR_WRITE_ENABLED },
    { name: 'stripe', mode: isMocked('stripe', e) ? 'mock' : real(!!e.STRIPE_SECRET_KEY), writes: false },
  ];
}

/** Para pruebas: descarta todos los proveedores (y el estado de los simulados). */
export function resetProviders(): void {
  g.__cloudinProviders = undefined;
}

