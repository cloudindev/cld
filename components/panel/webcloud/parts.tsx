// Piezas de servidor de Web Cloud: barra de uso, aviso de error del proveedor y ayudas de la ficha.
import { cx, ErrorState, Notice, OpenTicketButton, WritesDisabledNotice } from '@/components/panel/ui';
import type { Loaded } from '@/server/webcloud/hosting';
import { formatMb, usagePercent } from '@/server/webcloud/policy';
import w from './webcloud.module.css';

export function UsageBar({ label, usedMb, limitMb, unit = 'mb', used, limit }: { label: string; usedMb?: number | null; limitMb?: number | null; unit?: 'mb' | 'count'; used?: number | null; limit?: number | null }) {
  const u = unit === 'mb' ? (usedMb ?? null) : (used ?? null);
  const l = unit === 'mb' ? (limitMb ?? null) : (limit ?? null);
  const pct = usagePercent(u, l);
  const fmt = (v: number | null) => (unit === 'mb' ? formatMb(v) : v === null ? '—' : v.toLocaleString('es-ES'));
  return (
    <div className={w.usage}>
      <div className={w.usageHead}>
        <span>{label}</span>
        <strong>{u === null && l === null ? <span style={{ fontWeight: 400, color: 'var(--p-muted)' }}>Sin datos todavía</span> : <>{fmt(u)} {l === null ? <span style={{ fontWeight: 400, color: 'var(--p-muted)' }}>· sin límite</span> : <>de {fmt(l)}</>}</>}</strong>
      </div>
      {pct !== null && (
        <div className={w.bar} role="meter" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct} aria-valuetext={`${pct} %`}>
          <span className={cx(w.barFill, pct >= 90 ? w.barDanger : pct >= 75 && w.barWarn)} style={{ width: `${pct}%` }} />
        </div>
      )}
    </div>
  );
}

/**
 * Estado de error de una sección que depende de Plesk. «No configurado» o «sin permiso» se explican
 * como «todavía no disponible» con un ticket; el resto, como error temporal.
 */
export function ProviderProblem<T>({ result, serviceId, what }: { result: Extract<Loaded<T>, { ok: false }>; serviceId: number; what: string }) {
  if (result.kind === 'writes_disabled') return <WritesDisabledNotice what={what} />;
  if (result.kind === 'not_configured' || result.kind === 'permission_denied' || result.kind === 'unsupported') {
    return (
      <Notice tone="info" title="Todavía no disponible desde el panel">
        {what} aún no se puede gestionar desde aquí para este alojamiento. Si necesitas un cambio, ábrenos un ticket y lo hacemos nosotros.
        <div style={{ marginTop: 10 }}><OpenTicketButton serviceId={serviceId} subject={what} small /></div>
      </Notice>
    );
  }
  if (result.kind === 'not_found') {
    return (
      <Notice tone="warning" title="No encontramos este alojamiento en el servidor">
        Puede que se esté moviendo de servidor o que su dominio haya cambiado. Ábrenos un ticket y lo revisamos.
        <div style={{ marginTop: 10 }}><OpenTicketButton serviceId={serviceId} subject={`${what}: alojamiento no encontrado en el servidor`} small /></div>
      </Notice>
    );
  }
  return <ErrorState message={result.message} action={<OpenTicketButton serviceId={serviceId} subject={what} small />} />;
}

/** Aviso de solo lectura cuando el alojamiento no está activo. */
export function ReadOnlyNotice({ status, serviceId }: { status: string; serviceId: number }) {
  if (status === 'Active') return null;
  return (
    <Notice tone="warning" title={status === 'Suspended' ? 'Alojamiento suspendido' : 'Alojamiento no activo'}>
      Mientras tanto puedes consultar sus datos, pero no cambiar nada. {status === 'Suspended' ? 'Suele deberse a una factura pendiente: revisa ' : 'Revisa '}
      <a href="/panel/facturas/">tus facturas</a> o abre un ticket.
      <div style={{ marginTop: 10 }}><OpenTicketButton serviceId={serviceId} subject="Alojamiento suspendido" small /></div>
    </Notice>
  );
}

/** Herramienta sin API (ficheros, SSH, cron, phpMyAdmin…): explicación + ticket ya rellenado. Nunca un botón falso. */
export function TicketTool({ title, text, serviceId, subject }: { title: string; text: string; serviceId: number; subject: string }) {
  return (
    <li className={w.toolItem}>
      <div style={{ minWidth: 0, flex: '1 1 260px' }}>
        <strong>{title}</strong>
        <p>{text}</p>
      </div>
      <OpenTicketButton serviceId={serviceId} subject={subject} small label="Pedirlo por ticket" />
    </li>
  );
}

export { w as webcloudStyles };
