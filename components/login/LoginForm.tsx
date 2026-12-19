'use client';
// Formulario de acceso al área de cliente. Envía a la Server Action loginAction (app/(site)/iniciar-sesion/
// actions.ts), que valida con WHMCS (ValidateLogin) y crea la sesión del panel. NOTAS.md, punto 44.
import { useActionState, useEffect, useState } from 'react';
import { login as c } from '@/content/global';
import { loginAction } from '@/app/(site)/iniciar-sesion/actions';
import { initialAuthState } from './form-state';
import { useNextParam, useSessionHint, useHardRedirect } from './hooks';
import s from './Login.module.css';

export function LoginForm() {
  const [show, setShow] = useState(false);
  const [state, action, pending] = useActionState(loginAction, initialAuthState);
  useHardRedirect(state);
  const next = useNextParam();
  const loggedIn = useSessionHint();
  const [email, setEmail] = useState('');
  useEffect(() => { if (state.values?.email) setEmail(state.values.email); }, [state.values?.email]);

  return (
    <form className={s.form} action={action}>
      {loggedIn && (
        <p className={s.info} role="status">
          {c.loggedIn} <a href={next || '/panel/'}>{c.goPanel}</a>
        </p>
      )}
      <input type="hidden" name="next" value={next} />
      <label className={s.field}>
        <span className={s.label}>{c.email}</span>
        <input className={s.input} type="email" name="email" autoComplete="username" placeholder={c.emailPlaceholder} required value={email} onChange={e => setEmail(e.target.value)} aria-invalid={!!state.fieldErrors?.email} />
        {state.fieldErrors?.email && <span className={s.fieldError}>{state.fieldErrors.email}</span>}
      </label>
      <label className={s.field}>
        <span className={s.labelRow}>
          <span className={s.label}>{c.password}</span>
          <a className={s.forgot} href={c.forgot.href}>{c.forgot.label}</a>
        </span>
        <span className={s.pwd}>
          <input className={s.input} type={show ? 'text' : 'password'} name="password" autoComplete="current-password" required aria-invalid={!!state.fieldErrors?.password} />
          <button type="button" className={s.show} onClick={() => setShow(v => !v)} aria-pressed={show}>{show ? c.hide : c.show}</button>
        </span>
      </label>
      <label className={s.check}>
        <input type="checkbox" name="remember" /> <span>{c.remember}</span>
      </label>
      {state.status === 'error' && state.message && (
        <p className={s.error} role="alert">
          {state.message} {state.fallbackLink && <a href={state.fallbackLink.href}>{state.fallbackLink.label}</a>}
        </p>
      )}
      <button className={s.submit} type="submit" disabled={pending}>{pending ? c.sending : c.submit}</button>
    </form>
  );
}
