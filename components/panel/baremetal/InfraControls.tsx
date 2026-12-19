'use client';
// Gestión de la máquina con el proveedor de infraestructura: encendido, consola, reinstalación y snapshots.
// Cada botón es un formulario propio (una Server Action) para que su respuesta salga junto a él.
import { useActionState, useEffect, useRef, useState } from 'react';
import { ExternalLink } from 'lucide-react';
import { Badge, buttonClass, Card, DataTable, EmptyState, Notice, type ButtonVariant } from '@/components/panel/ui';
import f from '@/components/panel/forms.module.css';
import { formatDateTime } from '@/lib/panel/format';
import { infraAction } from '@/server/baremetal/actions';
import type { InfraLive, InfraOk } from '@/server/baremetal/operations';
import { INFRA_OPS, infraOpAllowed, POWER_STATE_LABEL, type InfraOp } from '@/server/baremetal/rules';
import type { InfraServer, OsImage, Snapshot } from '@/server/providers/infra/types';
import { Feedback, useFormToken, type FormState } from './Feedback';
import s from './baremetal.module.css';

export interface InfraControlsProps {
  serviceId: number;
  route: 'vps' | 'dedicados';
  server: Pick<InfraServer, 'powerState' | 'os' | 'capabilities' | 'maxSnapshots'>;
  snapshots: Snapshot[];
  images: OsImage[] | null;
  /** Estado del servicio en WHMCS (solo con «Active» se puede gestionar). */
  serviceStatus: string;
  writeEnabled: boolean;
  token: string;
}

function tokenFor(base: string, key: string): string {
  return `${base}-${key}`.replace(/[^A-Za-z0-9_-]/g, '_').slice(0, 64);
}

/** Un formulario de una operación: campos ocultos, casilla de confirmación si hace falta, botón y respuesta. */
function OpForm({ op, serviceId, route, baseToken, tokenKey, variant = 'secondary', label, disabledReason, children, expand, onSuccess }: {
  op: InfraOp;
  serviceId: number;
  route: 'vps' | 'dedicados';
  baseToken: string;
  tokenKey: string;
  variant?: ButtonVariant;
  label?: string;
  disabledReason?: string;
  children?: React.ReactNode;
  /** Con confirmación: el botón abre un panel con la casilla y el envío. */
  expand?: boolean;
  /** Tras un éxito: el estado nuevo de la máquina (snapshots, encendido…) para pintarlo sin recargar. */
  onSuccess?: (result: InfraOk) => void;
}) {
  const [state, action, pending] = useActionState<FormState<InfraOk>, FormData>(infraAction, { ok: null });
  const token = useFormToken(tokenFor(baseToken, tokenKey), state);
  const notified = useRef<unknown>(null);
  useEffect(() => {
    if (state.ok === true && notified.current !== state) {
      notified.current = state;
      onSuccess?.(state);
    }
  }, [state, onSuccess]);
  const info = INFRA_OPS[op];
  const text = label ?? info.label;
  const disabled = pending || !!disabledReason;
  const fields = (
    <>
      <input type="hidden" name="serviceId" value={serviceId} />
      <input type="hidden" name="route" value={route} />
      <input type="hidden" name="op" value={op} />
      <input type="hidden" name="token" value={token} />
    </>
  );
  const success = state.ok === true ? (
    state.console ? (
      <>
        {state.message}{' '}
        <a className={s.consoleLink} href={state.console.url} target="_blank" rel="noopener noreferrer">
          Abrir la consola <ExternalLink size={14} aria-hidden="true" />
        </a>{' '}
        <span className={s.sub}>Caduca: {formatDateTime(state.console.expiresAt)}</span>
      </>
    ) : (
      state.message
    )
  ) : null;

  if (expand && (info.confirm || children)) {
    return (
      <div>
        <details className={s.opDetails}>
          <summary className={buttonClass(variant, true)} aria-disabled={disabled ? 'true' : undefined} onClick={e => { if (disabled) e.preventDefault(); }} title={disabledReason}>
            {text}
          </summary>
          <form action={action} className={s.opPanel} aria-label={text}>
            {fields}
            {children}
            {info.confirm && (
              <label className={f.check}>
                <input type="checkbox" name="confirm" required />
                <span>{info.confirm}</span>
              </label>
            )}
            {info.reauth && <span className={f.help}>Te pediremos confirmar tu identidad si no lo has hecho hace poco.</span>}
            <div className={f.actions}>
              <button type="submit" className={buttonClass(variant === 'danger' ? 'danger' : 'primary', true)} disabled={disabled}>{pending ? 'Enviando…' : `${text}: confirmar`}</button>
            </div>
          </form>
        </details>
        <Feedback state={state} success={success} />
      </div>
    );
  }

  return (
    <div>
      <form action={action} aria-label={text} className={s.inline}>
        {fields}
        {children}
        <button type="submit" className={buttonClass(variant, true)} disabled={disabled} title={disabledReason}>{pending ? 'Enviando…' : text}</button>
      </form>
      <Feedback state={state} success={success} />
    </div>
  );
}

export function InfraControls({ serviceId, route, server, snapshots: initialSnapshots, images, serviceStatus, writeEnabled, token }: InfraControlsProps) {
  const [live, setLive] = useState<InfraLive>({ powerState: server.powerState, os: server.os, snapshots: initialSnapshots });
  const [snapNotice, setSnapNotice] = useState<string | null>(null);
  const machine = { ...server, powerState: live.powerState };
  const snapshots = live.snapshots;
  const blocked = (op: InfraOp): string | undefined => {
    const check = infraOpAllowed(op, serviceStatus, machine, snapshots.length);
    return check.ok ? undefined : check.reason;
  };
  const onSuccess = (r: InfraOk) => {
    if (r.live) setLive(r.live);
    // Al borrar, la fila (y su mensaje) desaparece: el aviso sale debajo de la tabla.
    if (r.op === 'snapshot.delete') setSnapNotice(r.message);
    else if (r.op.startsWith('snapshot.')) setSnapNotice(null);
  };
  const power = POWER_STATE_LABEL[live.powerState];
  const has = (c: InfraServer['capabilities'][number]) => server.capabilities.includes(c);
  const common = { serviceId, route, baseToken: token, onSuccess };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
      {!writeEnabled && (
        <Notice tone="warning" title="Todavía no disponible desde el panel">
          Puedes ver el estado del servidor, pero las acciones aún no se pueden hacer desde aquí. Usa los tickets de abajo y lo hacemos nosotros.
        </Notice>
      )}

      {has('power') && (
        <Card title="Encendido" actions={<Badge tone={power.tone}>{power.label}</Badge>}>
          <p className={f.help} style={{ marginBottom: 12 }}>Sistema: {live.os ?? 'desconocido'}</p>
          <div className={s.powerRow}>
            <OpForm {...common} op="start" tokenKey="start" variant="primary" disabledReason={blocked('start')} />
            <OpForm {...common} op="reboot" tokenKey="reboot" expand disabledReason={blocked('reboot')} />
            <OpForm {...common} op="stop" tokenKey="stop" variant="danger" expand disabledReason={blocked('stop')} />
          </div>
        </Card>
      )}

      {has('console') && (
        <Card title="Consola">
          <p className={f.help} style={{ marginBottom: 12 }}>Acceso a la pantalla del servidor desde el navegador, aunque no responda por SSH. El enlace es de un solo uso y caduca en unos minutos.</p>
          <OpForm {...common} op="console" tokenKey="console" disabledReason={blocked('console')} />
        </Card>
      )}

      {has('snapshots') && (
        <Card title={`Snapshots (${snapshots.length} de ${server.maxSnapshots})`} flush>
          {snapshots.length === 0 ? (
            <EmptyState title="No tienes snapshots" text="Haz uno antes de un cambio delicado: podrás volver a ese punto si algo sale mal." />
          ) : (
            <DataTable
              caption="Snapshots del servidor"
              rows={snapshots}
              rowKey={r => r.snapshotId}
              columns={[
                { key: 'name', label: 'Nombre', primary: true, render: r => r.name },
                { key: 'date', label: 'Creado', render: r => formatDateTime(r.createdAt) },
                { key: 'size', label: 'Tamaño', render: r => (r.sizeGb === null ? '—' : `${String(r.sizeGb).replace('.', ',')} GB`) },
                {
                  key: 'actions',
                  label: 'Acciones',
                  render: r => (
                    <div className={s.powerRow}>
                      <OpForm {...common} op="snapshot.restore" tokenKey={`restore-${r.snapshotId}`} expand disabledReason={blocked('snapshot.restore')} label="Restaurar">
                        <input type="hidden" name="snapshotId" value={r.snapshotId} />
                      </OpForm>
                      <OpForm {...common} op="snapshot.delete" tokenKey={`delete-${r.snapshotId}`} variant="danger" expand disabledReason={blocked('snapshot.delete')} label="Borrar">
                        <input type="hidden" name="snapshotId" value={r.snapshotId} />
                      </OpForm>
                    </div>
                  ),
                },
              ]}
            />
          )}
          <div style={{ padding: 20, borderTop: '1px solid var(--p-border)' }}>
            {snapNotice && <div style={{ marginBottom: 12 }}><Notice tone="success">{snapNotice}</Notice></div>}
            <OpForm {...common} op="snapshot.create" tokenKey="create" variant="primary" disabledReason={blocked('snapshot.create')}>
              <label className={`${f.field} ${s.grow}`}>
                <span className={f.label}>Nombre del snapshot</span>
                <input className={f.input} name="name" required maxLength={40} placeholder="Antes de actualizar" />
              </label>
            </OpForm>
          </div>
        </Card>
      )}

      {has('reinstall') && (
        <Card title="Reinstalar el sistema">
          <p className={f.help} style={{ marginBottom: 12 }}>Instala de cero el sistema operativo que elijas. <strong className={s.danger}>Se borra todo el disco.</strong> Te enviaremos por email los datos de acceso nuevos.</p>
          {images && images.length > 0 ? (
            <OpForm {...common} op="reinstall" tokenKey="reinstall" variant="danger" expand disabledReason={blocked('reinstall')} label="Reinstalar">
              <label className={f.field}>
                <span className={f.label}>Sistema operativo</span>
                <select className={f.select} name="imageId" required defaultValue="">
                  <option value="" disabled>Elige uno</option>
                  {images.map(i => <option key={i.imageId} value={i.imageId}>{i.name}</option>)}
                </select>
              </label>
            </OpForm>
          ) : (
            <p className={f.help}>No hay imágenes disponibles ahora mismo para este servidor.</p>
          )}
        </Card>
      )}
    </div>
  );
}
