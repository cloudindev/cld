'use client';
import { useActionState } from 'react';
import { verifyTotpAction } from '@/app/(site)/iniciar-sesion/actions';
import { initialAuthState } from './form-state';
import { useHardRedirect } from './hooks';
import s from './Login.module.css';

export function TotpForm() {
  const [state, action, pending] = useActionState(verifyTotpAction, initialAuthState);
  useHardRedirect(state);
  return (
    <form className={s.form} action={action}>
      <label className={s.field}>
        <span className={s.label}>Código</span>
        <input className={`${s.input} ${s.code}`} name="code" inputMode="text" autoComplete="one-time-code" autoFocus required maxLength={20} />
      </label>
      {state.status === 'error' && state.message && <p className={s.error} role="alert">{state.message}</p>}
      <button className={s.submit} type="submit" disabled={pending}>{pending ? 'Comprobando…' : 'Verificar'}</button>
      <p className={s.small}><a href="/iniciar-sesion/">Volver a empezar</a></p>
    </form>
  );
}
