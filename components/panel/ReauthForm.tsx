'use client';
import { useActionState, useEffect, useState } from 'react';
import { reauthAction } from '@/app/panel/_actions/reauth';
import { buttonClass, Notice } from './ui';
import f from './forms.module.css';

export function ReauthForm({ totpEnabled }: { totpEnabled: boolean }) {
  const [state, action, pending] = useActionState(reauthAction, {});
  const [next, setNext] = useState('/panel/');
  const [useCode, setUseCode] = useState(false);
  useEffect(() => {
    const raw = new URLSearchParams(window.location.search).get('next') ?? '';
    if (/^\/panel\//.test(raw) && !raw.includes('//')) setNext(raw);
  }, []);
  return (
    <form action={action} className={f.form} style={{ maxWidth: 420 }}>
      <input type="hidden" name="next" value={next} />
      {useCode ? (
        <label className={f.field}>
          <span className={f.label}>Código de verificación</span>
          <input className={f.input} name="code" autoComplete="one-time-code" inputMode="numeric" required maxLength={20} autoFocus />
        </label>
      ) : (
        <label className={f.field}>
          <span className={f.label}>Contraseña</span>
          <input className={f.input} name="password" type="password" autoComplete="current-password" required autoFocus />
        </label>
      )}
      {state.error && <Notice tone="danger">{state.error}</Notice>}
      <div className={f.actions}>
        <button type="submit" className={buttonClass('primary')} disabled={pending}>{pending ? 'Comprobando…' : 'Confirmar'}</button>
        {totpEnabled && (
          <button type="button" className={buttonClass('ghost')} onClick={() => setUseCode(v => !v)}>
            {useCode ? 'Usar la contraseña' : 'Usar el código de verificación'}
          </button>
        )}
      </div>
    </form>
  );
}
