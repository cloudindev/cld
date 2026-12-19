'use client';
import { useActionState } from 'react';
import { recoverAction } from '@/app/(site)/iniciar-sesion/actions';
import { initialAuthState } from './form-state';
import s from './Login.module.css';

export function RecoverForm() {
  const [state, action, pending] = useActionState(recoverAction, initialAuthState);
  if (state.status === 'done') return <p className={s.done} role="status">{state.message}</p>;
  return (
    <form className={s.form} action={action}>
      <label className={s.field}>
        <span className={s.label}>Correo electrónico</span>
        <input className={s.input} type="email" name="email" autoComplete="email" required aria-invalid={!!state.fieldErrors?.email} />
        {state.fieldErrors?.email && <span className={s.fieldError}>{state.fieldErrors.email}</span>}
      </label>
      {state.status === 'error' && state.message && (
        <p className={s.error} role="alert">
          {state.message} {state.fallbackLink && <a href={state.fallbackLink.href}>{state.fallbackLink.label}</a>}
        </p>
      )}
      <button className={s.submit} type="submit" disabled={pending}>{pending ? 'Enviando…' : 'Enviar el enlace'}</button>
    </form>
  );
}
