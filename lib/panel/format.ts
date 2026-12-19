/**
 * Formatos del panel (es-ES). Sin dependencias de servidor: se usan en componentes de servidor y cliente.
 * Fechas de WHMCS: `AAAA-MM-DD` o `AAAA-MM-DD hh:mm:ss`, en la hora de Madrid.
 */

const money = new Map<string, Intl.NumberFormat>();

export function formatMoney(cents: number, currency = 'EUR'): string {
  let f = money.get(currency);
  if (!f) {
    f = new Intl.NumberFormat('es-ES', { style: 'currency', currency, minimumFractionDigits: 2, maximumFractionDigits: 2 });
    money.set(currency, f);
  }
  return f.format(cents / 100);
}

function toDate(value: string | Date | null | undefined): Date | null {
  if (!value) return null;
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value;
  const iso = /^\d{4}-\d{2}-\d{2}$/.test(value) ? `${value}T12:00:00Z` : value.replace(' ', 'T') + (/[zZ]|[+-]\d\d:?\d\d$/.test(value) ? '' : 'Z');
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? null : d;
}

const dateFmt = new Intl.DateTimeFormat('es-ES', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Europe/Madrid' });
const dateTimeFmt = new Intl.DateTimeFormat('es-ES', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Madrid' });

export function formatDate(value: string | Date | null | undefined, empty = '—'): string {
  const d = toDate(value);
  return d ? dateFmt.format(d).replace('.', '') : empty;
}

export function formatDateTime(value: string | Date | null | undefined, empty = '—'): string {
  const d = toDate(value);
  return d ? dateTimeFmt.format(d).replace('.', '') : empty;
}

/** Días naturales desde hoy hasta la fecha (negativo si ya pasó). Null si no hay fecha. */
export function daysUntil(value: string | Date | null | undefined, now: Date = new Date()): number | null {
  const d = toDate(value);
  if (!d) return null;
  const start = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  const end = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());
  return Math.round((end - start) / 86_400_000);
}

/** «en 3 días», «mañana», «hoy», «hace 2 días». */
export function relativeDays(days: number | null): string {
  if (days === null) return '';
  if (days === 0) return 'hoy';
  if (days === 1) return 'mañana';
  if (days === -1) return 'ayer';
  return days > 0 ? `en ${days} días` : `hace ${-days} días`;
}

export const BILLING_CYCLE_LABEL: Record<string, string> = {
  'free account': 'Gratis',
  free: 'Gratis',
  'one time': 'Pago único',
  onetime: 'Pago único',
  monthly: 'Mensual',
  quarterly: 'Trimestral',
  'semi-annually': 'Semestral',
  semiannually: 'Semestral',
  annually: 'Anual',
  biennially: 'Bienal',
  triennially: 'Trienal',
};

export function billingCycleLabel(cycle: string | null | undefined): string {
  if (!cycle) return '—';
  return BILLING_CYCLE_LABEL[cycle.toLowerCase()] ?? cycle;
}
