// Planes desde la API de WHMCS (acción GetProducts).
// Se ejecuta SOLO en el servidor (build y revalidación cada hora): las credenciales viven en .env.local /
// variables de entorno de Vercel y nunca llegan al navegador.
// Requisito en WHMCS: la credencial API debe tener un rol con permiso «GetProducts». La llamada sale por el
// proxy de IP fija (WHMCS_PROXY_URL) si está configurado; si no, la IP del servidor debe estar en la lista blanca.

export type Plan = {
  pid: number;
  name: string;
  specs: { label: string; value: string }[]; // líneas «Etiqueta: valor» de la descripción
  features: string[];                         // resto de líneas de la descripción
  currency: { prefix: string; suffix: string };
  monthly: number | null;   // null = ciclo no disponible
  annually: number | null;
  orderUrl: string;         // «Contratar»: compra de la web (/comprar/) o, de respaldo, carrito de WHMCS (lib/orderLinks.ts)
};
export type PlansResult = { ok: true; plans: Plan[] } | { ok: false; error: string };

import { checkoutProductHref, newCheckoutEnabled, whmcsProductCart } from './orderLinks';

/** IDs de producto de WHMCS que se muestran (en este orden). Son también los únicos que se venden en la web
 *  (server/compra/catalog.ts). Catálogo nuevo del 2026-12-27: Correo, S, M y L de hosting; S, M, L y XL de VPS. */
export const PLAN_IDS = {
  web: [297, 298, 299, 300],
  vps: [301, 302, 303, 304],
} as const;

/** Planes de solo correo dentro de `PLAN_IDS.web`: no cuentan para el «desde» del hosting web ni salen en
 *  las páginas de WordPress y WooCommerce. */
export const MAIL_PIDS: readonly number[] = [297];

/** El hosting web (todo `PLAN_IDS.web`, correo incluido) solo se contrata al año: en la web se enseña su precio
 *  al mes (anual / 12) con «contratación anual» debajo, sin selector de ciclo, y la compra solo admite el anual
 *  (server/compra/catalog.ts). Los VPS mantienen mensual y anual. */
export const ANNUAL_ONLY_PIDS: readonly number[] = PLAN_IDS.web;
export const isAnnualOnly = (pid: number) => ANNUAL_ONLY_PIDS.includes(pid);

/** Nombre que se enseña de un plan de hosting web. En WHMCS se llaman «Correo», «S», «M» y «L»: en la web y en la
 *  compra son «Solo Correo», «Plan S», «Plan M» y «Plan L». Los VPS se quedan como están en WHMCS. */
export function webPlanName(pid: number, name: string): string {
  const n = name.trim();
  if (MAIL_PIDS.includes(pid)) return /^correo$/i.test(n) ? 'Solo Correo' : n;
  if (!(PLAN_IDS.web as readonly number[]).includes(pid) || n.length > 3) return n;
  return `Plan ${n}`;
}

/** Precio al mes que se enseña de un plan de contratación anual (anual / 12; si no hubiera anual, el mensual). */
export const annualMonthly = (p: Pick<Plan, 'monthly' | 'annually'>) => (p.annually != null ? p.annually / 12 : p.monthly);

type WhmcsPrice = Record<string, string | undefined> & { prefix?: string; suffix?: string };
type WhmcsProduct = { pid: number | string; name: string; description?: string; pricing?: Record<string, WhmcsPrice> };

export async function getPlans(pids: readonly number[]): Promise<PlansResult> {
  const url = process.env.WHMCS_API_URL, identifier = process.env.WHMCS_IDENTIFIER, secret = process.env.WHMCS_SECRET;
  if (!url || !identifier || !secret) return fail('Faltan WHMCS_API_URL / WHMCS_IDENTIFIER / WHMCS_SECRET');
  try {
    // WHMCS solo acepta IPs de su lista blanca y Vercel no tiene IP fija: si hay proxy (WHMCS_PROXY_URL), la llamada
    // sale por él, como las del panel (server/providers/billing/http.ts). WHMCS_DIRECT=true fuerza la llamada directa.
    const proxy = process.env.WHMCS_DIRECT !== 'true' ? process.env.WHMCS_PROXY_URL : undefined;
    const token = process.env.WHMCS_PROXY_TOKEN ?? '';
    const body = new URLSearchParams({ action: 'GetProducts', pid: pids.join(','), responsetype: 'json', identifier, secret });
    const headers: Record<string, string> = { 'content-type': 'application/x-www-form-urlencoded' };
    if (proxy) {
      headers['x-target-url'] = url;
      if (token) { headers['x-ola-token'] = token; body.set('ola_proxy_token', token); }
    }
    // Precios revisados cada hora (ISR) en lugar de congelarse en el build
    const res = await fetch(proxy ?? url, { method: 'POST', headers, body, next: { revalidate: 3600 } });
    const data = (await res.json()) as { result?: string; message?: string; products?: { product?: WhmcsProduct[] } };
    if (data.result !== 'success') return fail(data.message ?? `HTTP ${res.status}`);
    const byId = new Map((data.products?.product ?? []).map(p => [Number(p.pid), p]));
    const plans = pids.flatMap(pid => { const p = byId.get(pid); return p ? [toPlan(p)] : []; });
    return { ok: true, plans };
  } catch (e) {
    return fail(e instanceof Error ? e.message : String(e));
  }
}

function fail(error: string): PlansResult {
  console.warn(`[whmcs] No se pudieron cargar los planes: ${error}`);
  return { ok: false, error };
}

function toPlan(p: WhmcsProduct): Plan {
  const pricing = p.pricing ?? {};
  const cur = pricing.EUR ?? Object.values(pricing)[0] ?? {};
  const price = (v?: string) => { const n = Number(v); return Number.isFinite(n) && n >= 0 ? n : null; }; // WHMCS usa -1 = desactivado
  const lines = htmlToLines(p.description ?? '');
  const specs: Plan['specs'] = [], features: string[] = [];
  for (const l of lines) {
    if (/^características:?$/i.test(l)) continue; // encabezado, no es una característica
    const m = /^([^:]{1,30}):\s*(.+)$/.exec(l);
    if (m) specs.push({ label: m[1]!.trim(), value: m[2]!.trim() }); else features.push(l);
  }
  return {
    pid: Number(p.pid),
    name: webPlanName(Number(p.pid), decode(p.name)),
    specs, features,
    currency: { prefix: decode(cur.prefix ?? ''), suffix: decode(cur.suffix ?? ' €') },
    monthly: price(cur.monthly), annually: price(cur.annually),
    orderUrl: newCheckoutEnabled() ? checkoutProductHref(Number(p.pid)) : whmcsProductCart(Number(p.pid)),
  };
}

/** Descripción HTML de WHMCS → líneas de texto plano (no se inyecta HTML en la página). */
function htmlToLines(html: string) {
  return decode(html.replace(/<\s*(br|\/p|\/li|\/div|\/h\d)\s*\/?>/gi, '\n').replace(/<[^>]+>/g, ''))
    .split('\n').map(s => s.replace(/\s+/g, ' ').trim()).filter(Boolean);
}
function decode(s: string) {
  return s.replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#0?39;/g, "'").replace(/&euro;/g, '€');
}
