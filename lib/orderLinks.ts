// Enlaces de «Contratar» y buscadores de dominio de la web pública (área «compra», NOTAS.md, punto «Compra en la web»).
//
// Desde el 2026-12-19 la compra se hace en la propia web (/comprar/). Mientras las escrituras en WHMCS
// estén apagadas (WHMCS_WRITE_ENABLED=false), la web sigue mandando al carrito de WHMCS de siempre
// (panel.cloudin.pro/cart.php y /store/…), que es el respaldo. Se decide AL COMPILAR, porque las páginas
// públicas son estáticas: al cambiar el interruptor en Vercel hay que volver a desplegar.
//
// Sin dependencias de servidor: lo usan componentes de servidor durante el build (lib/whmcs.ts,
// DomainSearch, GenericPage) y el proceso de compra.

export const WHMCS_PANEL = 'https://panel.cloudin.pro';

/** `/store/<grupo>/<producto>` de WHMCS → pid (comprobado con GetProducts el 2026-12-19). */
export const STORE_SLUG_PIDS: Readonly<Record<string, number>> = {
  'hosting-web/starter': 1,
  'hosting-web/premiun': 2,
  'hosting-web/empresarial': 3,
  'hosting-web/cloud': 4,
  'hosting-web/business': 284,
  'hosting-wordpress/starter-1': 8,
  'hosting-wordpress/premium': 9,
  'hosting-wordpress/empresarial-1': 10,
  'ser/vps-kvm-starter': 85,
  'ser/servidores-vps': 14,
  'ser/cvps-2': 15,
  'cloud-hosting/cloud-starter': 5,
  'cloud-hosting/cloud-in2': 41,
  'cloud-hosting/cloud-in3': 42,
  'servidores-dedicados/servidor': 63,
};

const flag = (v: string | undefined) => v === 'true' || v === '1';

/**
 * ¿La web manda a la compra nueva? Sí con el WHMCS simulado (salvo MOCK_WRITES_DISABLED) o con el real y
 * WHMCS_WRITE_ENABLED=true. Es la misma regla que `billing().writeEnabled` en el servidor.
 */
export function newCheckoutEnabled(source: Record<string, string | undefined> = process.env): boolean {
  const mockOverride = source.MOCK_WHMCS;
  const mockWhmcs = mockOverride === 'true' || mockOverride === '1' || ((mockOverride === undefined || mockOverride === '') && flag(source.USE_MOCK_PROVIDERS));
  if (mockWhmcs) return !flag(source.MOCK_WRITES_DISABLED);
  return flag(source.WHMCS_WRITE_ENABLED);
}

export function checkoutProductHref(pid: number, cycle?: string): string {
  return `/comprar/?pid=${pid}${cycle ? `&billingcycle=${encodeURIComponent(cycle)}` : ''}`;
}

/** Formulario de búsqueda de dominios de la compra (POST con el campo `query`, como el de WHMCS). */
export const CHECKOUT_DOMAIN_SEARCH = '/comprar/buscar/';

export function whmcsProductCart(pid: number, cycle?: string): string {
  return `${WHMCS_PANEL}/cart.php?a=add&pid=${pid}${cycle ? `&billingcycle=${encodeURIComponent(cycle)}` : ''}`;
}

export function whmcsDomainCart(query?: string): string {
  return `${WHMCS_PANEL}/cart.php?a=add&domain=register${query ? `&query=${encodeURIComponent(query)}` : ''}`;
}

/** pid de un enlace de pedido de WHMCS (`cart.php?a=add&pid=…` o `/store/…`), o null si no lo es. */
export function pidFromWhmcsOrderUrl(href: string): { pid: number; cycle?: string } | null {
  let url: URL;
  try {
    url = new URL(href);
  } catch {
    return null;
  }
  if (url.origin !== WHMCS_PANEL) return null;
  if (url.pathname === '/cart.php' && url.searchParams.get('a') === 'add') {
    const pid = Number(url.searchParams.get('pid'));
    if (!Number.isInteger(pid) || pid <= 0) return null;
    const cycle = url.searchParams.get('billingcycle') ?? undefined;
    return cycle ? { pid, cycle } : { pid };
  }
  const store = /^\/store\/([a-z0-9-]+\/[a-z0-9-]+)\/?$/.exec(url.pathname);
  const pid = store ? STORE_SLUG_PIDS[store[1]!] : undefined;
  return pid ? { pid } : null;
}

export function isWhmcsDomainSearch(action: string): boolean {
  try {
    const url = new URL(action);
    return url.origin === WHMCS_PANEL && url.pathname === '/cart.php' && url.searchParams.get('a') === 'add' && url.searchParams.get('domain') === 'register';
  } catch {
    return false;
  }
}

/** Enlace de pedido de la web → compra nueva (o el mismo enlace si la compra nueva está apagada). */
export function orderHref(href: string, enabled = newCheckoutEnabled()): string {
  if (!enabled) return href;
  const hit = pidFromWhmcsOrderUrl(href);
  return hit ? checkoutProductHref(hit.pid, hit.cycle) : href;
}

/**
 * Atributos de un formulario de búsqueda de dominios: con la compra nueva va a /comprar/buscar/ en la
 * misma pestaña; si no, se queda como estaba (POST a WHMCS en otra pestaña).
 */
export function domainSearchForm<T extends { action?: unknown; target?: unknown }>(attrs: T, enabled = newCheckoutEnabled()): T {
  if (!enabled || typeof attrs.action !== 'string' || !isWhmcsDomainSearch(attrs.action)) return attrs;
  const { target: _target, ...rest } = attrs;
  return { ...rest, action: CHECKOUT_DOMAIN_SEARCH, method: 'post' } as unknown as T;
}
