import { buttonClass } from '@/components/panel/ui';
import type { InvoiceListView } from '@/server/cuenta/invoices';
import type { InvoiceFilter } from '@/server/cuenta/schemas';
import s from './cuenta.module.css';

const LABEL: Record<InvoiceFilter, string> = { todas: 'Todas', pendientes: 'Pendientes', pagadas: 'Pagadas', canceladas: 'Canceladas' };

export function invoicesHref(q: { estado: InvoiceFilter; anio?: number; p?: number }): string {
  const sp = new URLSearchParams();
  if (q.estado !== 'todas') sp.set('estado', q.estado);
  if (q.anio) sp.set('anio', String(q.anio));
  if (q.p && q.p > 1) sp.set('p', String(q.p));
  const qs = sp.toString();
  return `/panel/facturas/${qs ? `?${qs}` : ''}`;
}

/**
 * Filtros por estado (enlaces) y año (formulario GET: funciona sin JavaScript). Enlaces normales (carga
 * completa), no los del router: ver la decisión 11 del área en docs/panel/decisions.md.
 */
export function InvoiceFilters({ view, estado, anio }: { view: InvoiceListView; estado: InvoiceFilter; anio?: number }) {
  return (
    <div className={s.filters}>
      <nav className={s.chips} aria-label="Filtrar por estado">
        {(Object.keys(LABEL) as InvoiceFilter[]).map(k => (
          <a key={k} href={invoicesHref({ estado: k, anio })} className={s.chip} aria-current={k === estado ? 'page' : undefined}>
            {LABEL[k]} <span className={s.chipCount}>{view.counts[k]}</span>
          </a>
        ))}
      </nav>
      {view.years.length > 1 && (
        <form method="get" action="/panel/facturas/" className={s.yearForm}>
          {estado !== 'todas' && <input type="hidden" name="estado" value={estado} />}
          <label htmlFor="anio">Año</label>
          <select id="anio" name="anio" defaultValue={anio ? String(anio) : ''}>
            <option value="">Todos</option>
            {view.years.map(y => <option key={y} value={y}>{y}</option>)}
          </select>
          <button type="submit" className={buttonClass('secondary', true)}>Filtrar</button>
        </form>
      )}
    </div>
  );
}

export function Pager({ view, estado, anio }: { view: InvoiceListView; estado: InvoiceFilter; anio?: number }) {
  if (view.pages <= 1) return null;
  return (
    <nav className={s.pager} aria-label="Páginas">
      <span>Página {view.page} de {view.pages} · {view.total} {view.total === 1 ? 'factura' : 'facturas'}</span>
      <span className={s.pagerLinks}>
        {view.page > 1 && <a className={buttonClass('secondary', true)} href={invoicesHref({ estado, anio, p: view.page - 1 })}>Anterior</a>}
        {view.page < view.pages && <a className={buttonClass('secondary', true)} href={invoicesHref({ estado, anio, p: view.page + 1 })}>Siguiente</a>}
      </span>
    </nav>
  );
}
