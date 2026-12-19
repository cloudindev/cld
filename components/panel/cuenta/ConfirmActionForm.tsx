'use client';
import { useActionState, useEffect, useState } from 'react';
import { buttonClass, type ButtonVariant } from '@/components/panel/ui';
import { IDLE, type ActionState } from '@/server/cuenta/state';
import { ActionNotice } from './ActionNotice';
import { reloadWithFlash } from './flash';
import s from './cuenta.module.css';

/**
 * Botón de una acción con confirmación en dos pasos (borrar, cerrar sesiones…): el primer clic enseña
 * «¿Seguro?» y solo el segundo envía, con `confirm=yes`. Tras hacerlo, recarga la página (o va a
 * `redirectTo`) con el resultado como aviso (flash.tsx).
 */
export function ConfirmActionForm({ action, fields, label, confirmText, confirmLabel = 'Sí, continuar', variant = 'danger', small = true, redirectTo, needsConfirm = true }: {
  action: (prev: ActionState, form: FormData) => Promise<ActionState>;
  fields: Record<string, string>;
  label: string;
  confirmText: string;
  confirmLabel?: string;
  variant?: ButtonVariant;
  small?: boolean;
  redirectTo?: string;
  needsConfirm?: boolean;
}) {
  const [state, run, pending] = useActionState(action, IDLE);
  const [asking, setAsking] = useState(false);
  useEffect(() => {
    if (state.status !== 'ok') return;
    setAsking(false);
    reloadWithFlash(state.message, redirectTo);
  }, [state, redirectTo]);
  return (
    <form action={run} style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
      {Object.entries(fields).map(([k, v]) => <input key={k} type="hidden" name={k} value={v} />)}
      <input type="hidden" name="confirm" value="yes" />
      {needsConfirm && asking ? (
        <div className={s.confirmBox} role="alertdialog" aria-label={confirmText}>
          <span>{confirmText}</span>
          <button type="submit" className={buttonClass('danger', true)} disabled={pending}>{pending ? 'Un momento…' : confirmLabel}</button>
          <button type="button" className={buttonClass('ghost', true)} onClick={() => setAsking(false)}>Cancelar</button>
        </div>
      ) : needsConfirm ? (
        <button type="button" className={buttonClass(variant, small)} onClick={() => setAsking(true)}>{label}</button>
      ) : (
        <button type="submit" className={buttonClass(variant, small)} disabled={pending}>{pending ? 'Un momento…' : label}</button>
      )}
      {state.status !== 'ok' && <ActionNotice state={state} />}
    </form>
  );
}
