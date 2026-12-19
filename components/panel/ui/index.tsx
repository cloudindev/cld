// Kit de interfaz del panel (componentes de servidor). Lo comparten todas las áreas: no lo dupliques,
// amplíalo (ver docs/panel/areas.md: este fichero es «solo añadir»).
import Link from 'next/link';
import { AlertTriangle, Construction, Info, CircleCheck, OctagonAlert, Inbox } from 'lucide-react';
import { statusInfo, type Tone } from '@/lib/panel/status';
import s from './ui.module.css';

export { s as uiStyles };

export function cx(...names: (string | false | null | undefined)[]): string {
  return names.filter(Boolean).join(' ');
}

// ─── cabecera de página ─────────────────────────────────────────────────────
export interface Crumb { href?: string; label: string }

export function PageHeader({ title, eyebrow, description, actions, crumbs }: { title: string; eyebrow?: string; description?: React.ReactNode; actions?: React.ReactNode; crumbs?: Crumb[] }) {
  return (
    <div className={s.pageHeader}>
      <div style={{ minWidth: 0 }}>
        {crumbs && crumbs.length > 0 && (
          <nav aria-label="Migas de pan" className={s.crumbs}>
            {crumbs.map((c, i) => (
              <span key={`${c.label}-${i}`}>
                {c.href ? <Link href={c.href}>{c.label}</Link> : <span aria-current="page">{c.label}</span>}
                {i < crumbs.length - 1 && <span aria-hidden="true"> / </span>}
              </span>
            ))}
          </nav>
        )}
        {eyebrow && <p className={s.eyebrow}>{eyebrow}</p>}
        <h1 className={s.title}>{title}</h1>
        {description && <p className={s.description}>{description}</p>}
      </div>
      {actions && <div className={s.headerActions}>{actions}</div>}
    </div>
  );
}

// ─── tarjetas ───────────────────────────────────────────────────────────────
export function Card({ title, actions, children, flush, className, id }: { title?: React.ReactNode; actions?: React.ReactNode; children: React.ReactNode; flush?: boolean; className?: string; id?: string }) {
  return (
    <section className={cx(s.card, className)} id={id} aria-label={typeof title === 'string' ? title : undefined}>
      {(title || actions) && (
        <header className={s.cardHead}>
          {title && <h2 className={s.cardTitle}>{title}</h2>}
          {actions}
        </header>
      )}
      <div className={flush ? s.cardFlush : s.cardBody}>{children}</div>
    </section>
  );
}

export function Stat({ label, value, hint, href, tone }: { label: string; value: React.ReactNode; hint?: React.ReactNode; href?: string; tone?: 'warning' | 'danger' | 'success' }) {
  const cls = cx(s.card, s.stat, tone === 'warning' && s.toneWarning, tone === 'danger' && s.toneDanger, tone === 'success' && s.toneSuccess);
  const body = (
    <>
      <span className={s.statLabel}>{label}</span>
      <span className={s.statValue}>{value}</span>
      {hint && <span className={s.statHint}>{hint}</span>}
    </>
  );
  return href ? <Link href={href} className={cls}>{body}</Link> : <div className={cls}>{body}</div>;
}

// ─── badges ─────────────────────────────────────────────────────────────────
export function Badge({ tone, children }: { tone: Tone; children: React.ReactNode }) {
  return <span className={cx(s.badge, s[tone])}>{children}</span>;
}

/** Estado de WHMCS (servicio, dominio, factura o ticket) en español y con su color. */
export function StatusBadge({ status }: { status: string | null | undefined }) {
  const { label, tone } = statusInfo(status);
  return <Badge tone={tone}>{label}</Badge>;
}

// ─── tabla responsive (en móvil cada fila es una ficha) ─────────────────────
export interface Column<T> {
  key: string;
  label: string;
  render: (row: T) => React.ReactNode;
  align?: 'right';
  /** La columna principal: en móvil hace de título de la ficha. */
  primary?: boolean;
  /** Sin partir en escritorio (fechas, números). Las columnas alineadas a la derecha ya van sin partir. */
  nowrap?: boolean;
}

export function DataTable<T>({ columns, rows, rowKey, caption }: { columns: Column<T>[]; rows: T[]; rowKey: (row: T) => string | number; caption?: string }) {
  return (
    <table className={s.table}>
      {caption && <caption className="sr-only">{caption}</caption>}
      <thead>
        <tr>{columns.map(c => <th key={c.key} scope="col" className={c.align === 'right' ? s.right : undefined}>{c.label}</th>)}</tr>
      </thead>
      <tbody>
        {rows.map(row => (
          <tr key={rowKey(row)}>
            {columns.map(c => (
              <td key={c.key} data-label={c.label} data-primary={c.primary ? '' : undefined} className={cx(c.align === 'right' && s.right, (c.nowrap || c.align === 'right') && s.nowrap) || undefined}>{c.render(row)}</td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

// ─── estados ────────────────────────────────────────────────────────────────
/** `heading`: cuando el estado ocupa toda la página (404, error) su título es el h1 de la página. */
export function EmptyState({ title, text, action, icon, heading }: { title: string; text?: React.ReactNode; action?: React.ReactNode; icon?: React.ReactNode; heading?: boolean }) {
  const Title = heading ? 'h1' : 'p';
  return (
    <div className={s.empty}>
      <span className={s.emptyIcon} aria-hidden="true">{icon ?? <Inbox size={26} />}</span>
      <Title className={s.emptyTitle}>{title}</Title>
      {text && <p className={s.emptyText}>{text}</p>}
      {action}
    </div>
  );
}

export function ErrorState({ title = 'No hemos podido cargar esta información', message, action, heading }: { title?: string; message?: string; action?: React.ReactNode; heading?: boolean }) {
  const Title = heading ? 'h1' : 'p';
  return (
    <div className={s.empty} role="alert">
      <span className={s.emptyIcon} style={{ background: 'var(--p-danger-bg)', color: 'var(--p-danger)' }} aria-hidden="true"><OctagonAlert size={26} /></span>
      <Title className={s.emptyTitle}>{title}</Title>
      <p className={s.emptyText}>{message ?? 'Puede ser algo temporal. Recarga la página en unos minutos o abre un ticket si sigue pasando.'}</p>
      {action}
    </div>
  );
}

const NOTICE_ICON = { info: Info, warning: AlertTriangle, danger: OctagonAlert, success: CircleCheck, neutral: Info } as const;

export function Notice({ tone = 'info', title, children }: { tone?: Tone; title?: string; children?: React.ReactNode }) {
  const Icon = NOTICE_ICON[tone];
  return (
    <div className={cx(s.notice, s[tone])} role={tone === 'danger' ? 'alert' : 'status'}>
      <Icon size={18} aria-hidden="true" />
      <div>
        {title && <p className={s.noticeTitle}>{title}</p>}
        {children}
      </div>
    </div>
  );
}

/** Aviso estándar cuando el interruptor de escritura de un proveedor está apagado. */
export function WritesDisabledNotice({ what = 'Esta acción' }: { what?: string }) {
  return (
    <Notice tone="warning" title="Todavía no disponible desde el panel">
      {what} aún no se puede hacer desde aquí. Si la necesitas ahora, <Link href="/panel/soporte/nuevo/">abre un ticket</Link> y la hacemos nosotros.
    </Notice>
  );
}

export function Skeleton({ lines = 3, height }: { lines?: number; height?: number }) {
  return (
    <div aria-hidden="true" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
      {Array.from({ length: lines }, (_, i) => <span key={i} className={s.skeleton} style={{ width: `${90 - ((i * 17) % 40)}%`, height }} />)}
    </div>
  );
}

// ─── botones y enlaces ──────────────────────────────────────────────────────
export type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger';

export function buttonClass(variant: ButtonVariant = 'primary', small = false): string {
  return cx(s.btn, variant === 'danger' ? s.dangerBtn : s[variant], small && s.small);
}

export function ButtonLink({ href, variant = 'primary', small, children }: { href: string; variant?: ButtonVariant; small?: boolean; children: React.ReactNode }) {
  return <Link href={href} className={buttonClass(variant, small)}>{children}</Link>;
}

/**
 * «Abrir ticket» con el servicio o dominio ya elegido. Es la respuesta estándar para lo que no tiene API
 * (ficheros, SSH, cron, phpMyAdmin, registrador desconocido…): nunca un botón falso.
 */
export function openTicketHref(opts: { serviceId?: number; domainId?: number; subject?: string; department?: 'tecnico' | 'facturacion' | 'comercial' } = {}): string {
  const q = new URLSearchParams();
  if (opts.serviceId) q.set('servicio', String(opts.serviceId));
  if (opts.domainId) q.set('dominio', String(opts.domainId));
  if (opts.subject) q.set('asunto', opts.subject.slice(0, 120));
  if (opts.department) q.set('departamento', opts.department);
  const qs = q.toString();
  return `/panel/soporte/nuevo/${qs ? `?${qs}` : ''}`;
}

export function OpenTicketButton({ label = 'Abrir ticket', variant = 'secondary', small, ...opts }: { label?: string; variant?: ButtonVariant; small?: boolean } & Parameters<typeof openTicketHref>[0]) {
  return <ButtonLink href={openTicketHref(opts)} variant={variant} small={small}>{label}</ButtonLink>;
}

// ─── listas de datos ────────────────────────────────────────────────────────
export function DefinitionList({ items }: { items: { label: string; value: React.ReactNode }[] }) {
  return (
    <dl className={s.dl}>
      {items.map(i => (
        <div key={i.label} style={{ display: 'contents' }}>
          <dt>{i.label}</dt>
          <dd>{i.value}</dd>
        </div>
      ))}
    </dl>
  );
}

// ─── «En construcción» (marcador de cada ruta hasta que su área la implemente) ──
export type PanelArea = 'cuenta' | 'soporte' | 'webcloud' | 'dominios' | 'baremetal' | 'compra' | 'base';

export function UnderConstruction({ title, intro, planned, area, crumbs }: { title: string; intro: string; planned: string[]; area: PanelArea; crumbs?: Crumb[] }) {
  return (
    <>
      <PageHeader title={title} crumbs={crumbs} />
      <section className={cx(s.card, s.construction)} data-testid="under-construction" data-area={area}>
        <span className={s.constructionIcon} aria-hidden="true"><Construction size={30} /></span>
        <div>
          <h2 className={s.cardTitle}>En construcción</h2>
          <p className={s.description}>{intro}</p>
          <ul className={s.constructionList}>{planned.map(p => <li key={p}>{p}</li>)}</ul>
          <p className={s.description}>Mientras tanto, si necesitas algo de esta sección, <Link href="/panel/soporte/nuevo/">abre un ticket</Link> y lo hacemos por ti.</p>
          <span className={s.ownerTag}>Área: {area}</span>
        </div>
      </section>
    </>
  );
}
