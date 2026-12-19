'use client';
import Link from 'next/link';
import { useId } from 'react';
import { buttonClass, Notice } from '@/components/panel/ui';
import f from '@/components/panel/forms.module.css';
import { MESSAGE_MAX, SUBJECT_MAX } from '@/server/soporte/limits';
import { AttachmentInput } from './AttachmentInput';
import { useMultipartSubmit } from './submit';
import st from './soporte.module.css';

export interface TicketFormProps {
  departments: { departmentId: number; name: string }[];
  related: { value: string; label: string; group: 'Servicios' | 'Dominios' }[];
  /** No se pudieron cargar los servicios: el desplegable queda solo con «Ninguno en concreto». */
  relatedUnavailable: boolean;
  prefill: { related: string | null; subject: string; departmentId: number | null };
}

/** Formulario «Abrir un ticket». Sin JavaScript se envía igual (multipart) y el servidor redirige. */
export function TicketForm({ departments, related, relatedUnavailable, prefill }: TicketFormProps) {
  const { pending, error, submit } = useMultipartSubmit();
  const id = useId();
  const fe = error?.fields ?? {};
  const services = related.filter(r => r.group === 'Servicios');
  const domains = related.filter(r => r.group === 'Dominios');
  const describedBy = (name: string, help?: boolean) => [help ? `${id}-${name}-help` : '', fe[name] ? `${id}-${name}-error` : ''].filter(Boolean).join(' ') || undefined;
  const fieldError = (name: string) => (fe[name] ? <p id={`${id}-${name}-error`} className={f.error}>{fe[name]}</p> : null);

  return (
    <form action="/panel/soporte/nuevo/enviar/" method="post" encType="multipart/form-data" className={f.form} onSubmit={submit} data-testid="ticket-form">
      <div className={f.row}>
        <div className={f.field}>
          <label htmlFor={`${id}-dept`} className={f.label}>Departamento</label>
          <select id={`${id}-dept`} name="departmentId" className={f.select} required defaultValue={prefill.departmentId ?? (departments.length === 1 ? departments[0]!.departmentId : '')} aria-invalid={fe.departmentId ? true : undefined} aria-describedby={describedBy('departmentId')}>
            <option value="" disabled>Elige un departamento</option>
            {departments.map(d => <option key={d.departmentId} value={d.departmentId}>{d.name}</option>)}
          </select>
          {fieldError('departmentId')}
        </div>
        <div className={f.field}>
          <label htmlFor={`${id}-prio`} className={f.label}>Prioridad</label>
          <select id={`${id}-prio`} name="priority" className={f.select} defaultValue="Medium" aria-describedby={`${id}-priority-help`}>
            <option value="Low">Baja</option>
            <option value="Medium">Media</option>
            <option value="High">Alta</option>
          </select>
          <p id={`${id}-priority-help`} className={f.help}>Alta solo si algo está caído o no funciona.</p>
        </div>
      </div>

      <div className={f.field}>
        <label htmlFor={`${id}-rel`} className={f.label}>¿Sobre qué servicio o dominio? <span className={st.optional}>(opcional)</span></label>
        <select id={`${id}-rel`} name="related" className={f.select} defaultValue={prefill.related ?? ''} aria-invalid={fe.related ? true : undefined} aria-describedby={describedBy('related', relatedUnavailable)}>
          <option value="">Ninguno en concreto</option>
          {services.length > 0 && <optgroup label="Servicios">{services.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}</optgroup>}
          {domains.length > 0 && <optgroup label="Dominios">{domains.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}</optgroup>}
        </select>
        {relatedUnavailable && <p id={`${id}-related-help`} className={f.help}>Ahora mismo no podemos cargar tus servicios. Indícanos en el mensaje a cuál te refieres.</p>}
        {fieldError('related')}
      </div>

      <div className={f.field}>
        <label htmlFor={`${id}-subject`} className={f.label}>Asunto</label>
        <input id={`${id}-subject`} name="subject" className={f.input} required minLength={3} maxLength={SUBJECT_MAX} defaultValue={prefill.subject} autoComplete="off" aria-invalid={fe.subject ? true : undefined} aria-describedby={describedBy('subject')} />
        {fieldError('subject')}
      </div>

      <div className={f.field}>
        <label htmlFor={`${id}-message`} className={f.label}>Mensaje</label>
        <textarea id={`${id}-message`} name="message" className={`${f.textarea} ${st.messageInput}`} required minLength={10} maxLength={MESSAGE_MAX} aria-invalid={fe.message ? true : undefined} aria-describedby={describedBy('message', true)} />
        <p id={`${id}-message-help`} className={f.help}>Cuéntanos qué pasa, desde cuándo y qué has probado. Nunca te pediremos tu contraseña por aquí.</p>
        {fieldError('message')}
      </div>

      <AttachmentInput serverError={fe.attachments} disabled={pending} />

      {error && (
        <Notice tone={error.reason === 'writes_disabled' || error.reason === 'unavailable' ? 'warning' : 'danger'} title="No se ha podido enviar">
          {error.message}
          {error.reason === 'unauthenticated' && <> <a href="/iniciar-sesion/?next=%2Fpanel%2Fsoporte%2Fnuevo%2F">Iniciar sesión</a></>}
        </Notice>
      )}

      <div className={f.actions}>
        <button type="submit" className={buttonClass('primary')} disabled={pending} aria-busy={pending || undefined}>{pending ? 'Enviando…' : 'Enviar ticket'}</button>
        <Link href="/panel/soporte/" className={buttonClass('ghost')}>Cancelar</Link>
      </div>
    </form>
  );
}
