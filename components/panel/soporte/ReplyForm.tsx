'use client';
import { useId } from 'react';
import { buttonClass, Notice } from '@/components/panel/ui';
import f from '@/components/panel/forms.module.css';
import { MESSAGE_MAX } from '@/server/soporte/limits';
import { AttachmentInput } from './AttachmentInput';
import { useMultipartSubmit } from './submit';
import st from './soporte.module.css';

/** Responder a un ticket. Sin JavaScript se envía igual (multipart) y el servidor redirige. */
export function ReplyForm({ ticketId }: { ticketId: number }) {
  const { pending, error, submit } = useMultipartSubmit();
  const id = useId();
  const fe = error?.fields ?? {};
  return (
    <form action={`/panel/soporte/${ticketId}/responder/`} method="post" encType="multipart/form-data" className={f.form} onSubmit={submit} data-testid="reply-form">
      <div className={f.field}>
        <label htmlFor={`${id}-message`} className={f.label}>Tu respuesta</label>
        <textarea
          id={`${id}-message`}
          name="message"
          className={`${f.textarea} ${st.messageInput}`}
          required
          minLength={10}
          maxLength={MESSAGE_MAX}
          aria-invalid={fe.message ? true : undefined}
          aria-describedby={fe.message ? `${id}-message-error` : undefined}
        />
        {fe.message && <p id={`${id}-message-error`} className={f.error}>{fe.message}</p>}
      </div>
      <AttachmentInput serverError={fe.attachments} disabled={pending} />
      {error && (
        <Notice tone={error.reason === 'writes_disabled' || error.reason === 'unavailable' ? 'warning' : 'danger'} title="No se ha podido enviar">
          {error.message}
        </Notice>
      )}
      <div className={f.actions}>
        <button type="submit" className={buttonClass('primary')} disabled={pending} aria-busy={pending || undefined}>{pending ? 'Enviando…' : 'Enviar respuesta'}</button>
      </div>
    </form>
  );
}
