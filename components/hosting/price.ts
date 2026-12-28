// Precios de los planes de WHMCS para las páginas de hosting.
import { MAIL_PIDS, annualMonthly, isAnnualOnly, type Plan, type PlansResult } from '@/lib/whmcs';

export const MAX_PLANS = 4;   // los 4 primeros de PLAN_IDS (la compra admite todos)

export const fmt = (n: number) => n.toLocaleString('es-ES', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export const firstPlans = (r: PlansResult): PlansResult => (r.ok ? { ok: true, plans: r.plans.slice(0, MAX_PLANS) } : r);

const money = (p: Plan, n: number) => `${p.currency.prefix}${fmt(n)}${p.currency.suffix.trim() ? ` ${p.currency.suffix.trim()}` : ''}`;
export const priceLabel = money;

/** Sin los planes de solo correo (WordPress, WooCommerce). */
export const withoutMail = (r: PlansResult): PlansResult => (r.ok ? { ok: true, plans: r.plans.filter(p => !MAIL_PIDS.includes(p.pid)) } : r);

/** «Desde X €/mes»: el menor precio mensual (o anual / 12 si el plan solo se paga al año, como el hosting web:
 *  entonces `annual` y se pinta «contratación anual»). El plan de correo no cuenta: «Hosting web desde…» es el
 *  precio de un alojamiento. */
export function priceFrom(r: PlansResult): { amount: string; annual: boolean } | null {
  if (!r.ok) return null;
  let best: { n: number; p: Plan; annual: boolean } | null = null;
  for (const p of r.plans) {
    if (MAIL_PIDS.includes(p.pid)) continue;
    const yearly = isAnnualOnly(p.pid) || p.monthly == null;
    const n = yearly ? annualMonthly(p) : p.monthly;
    const c = n != null ? { n, annual: yearly && p.annually != null } : null;
    if (c && c.n > 0 && (!best || c.n < best.n)) best = { ...c, p };
  }
  return best ? { amount: money(best.p, best.n), annual: best.annual } : null;
}
