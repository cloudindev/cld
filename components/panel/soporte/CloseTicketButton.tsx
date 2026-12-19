'use client';
import { useState } from 'react';
import { CircleCheck } from 'lucide-react';
import { buttonClass, Notice } from '@/components/panel/ui';
import { useMultipartSubmit } from './submit';
import st from './soporte.module.css';

/**
 * «Cerrar ticket» en dos pasos (pide confirmación). Sin JavaScript el formulario se envía directamente:
 * cerrar no borra nada y el ticket se puede volver a abrir respondiendo desde el correo de WHMCS.
 */
export function CloseTicketButton({ ticketId }: { ticketId: number }) {
  const { pending, error, submit } = useMultipartSubmit();
  const [confirming, setConfirming] = useState(false);
  return (
    <form action={`/panel/soporte/${ticketId}/cerrar/`} method="post" className={st.closeForm} onSubmit={e => {
        if (confirming) return void submit(e);
        e.preventDefault();
        setConfirming(true);
      }}>
      {confirming ? (
        <div className={st.confirmRow} role="group" aria-label="Confirmar el cierre del ticket">
          <span className={st.confirmText}>¿Damos el ticket por resuelto?</span>
          <button type="submit" className={buttonClass('primary', true)} disabled={pending} autoFocus>{pending ? 'Cerrando…' : 'Sí, cerrarlo'}</button>
          <button type="button" className={buttonClass('ghost', true)} onClick={() => setConfirming(false)} disabled={pending}>No</button>
        </div>
      ) : (
        <button type="submit" className={buttonClass('secondary', true)}><CircleCheck size={16} aria-hidden="true" /> Cerrar ticket</button>
      )}
      {error && <Notice tone="danger">{error.message}</Notice>}
    </form>
  );
}
