'use client';
// Dominio de un alojamiento: registrar uno nuevo (DonDominio), transferirlo o usar uno que ya tienes.
// Envía a setDomainAction, que comprueba la sintaxis, la extensión y la disponibilidad en el servidor.
import { useActionState, useState } from 'react';
import { setDomainAction } from '@/app/(site)/comprar/actions';
import { initialCheckoutState } from './form-state';
import { withHardRedirect } from './hard-redirect';
import { SubmitButton } from './SubmitButton';
import s from './Checkout.module.css';

type Mode = 'register' | 'transfer' | 'own';

const MODES: { value: Mode; title: string; hint: string }[] = [
  { value: 'register', title: 'Registrar un dominio nuevo', hint: 'Comprobamos que esté libre' },
  { value: 'transfer', title: 'Transferir mi dominio', hint: 'Lo traes a Cloudin con su código' },
  { value: 'own', title: 'Ya tengo el dominio', hint: 'Solo cambias sus servidores DNS' },
];

export function DomainChoiceForm({ index, lineKey, mode, domain, idPrefix }: { index: number; lineKey: string; mode: Mode | null; domain: string | null; idPrefix: string }) {
  const [state, action] = useActionState(withHardRedirect(setDomainAction, prev => prev), initialCheckoutState);
  const [current, setCurrent] = useState<Mode>((state.values?.mode as Mode | undefined) ?? mode ?? 'register');
  const error = state.fieldErrors?.domain;
  const inputId = `${idPrefix}-domain`;
  return (
    <form className={s.form} action={action} noValidate>
      {domain && mode && (
        <p className={s.success} role="status" data-testid="domain-chosen">
          {mode === 'register' ? 'Registraremos' : mode === 'transfer' ? 'Transferiremos' : 'Usarás tu dominio'} <strong>{domain}</strong>. Puedes cambiarlo aquí.
        </p>
      )}
      <input type="hidden" name="index" value={index} />
      <input type="hidden" name="key" value={lineKey} />
      <fieldset className={s.fieldset}>
        <legend className={s.legend}>Dominio del alojamiento</legend>
        <div className={s.options}>
          {MODES.map(m => (
            <label key={m.value} className={s.option}>
              <input type="radio" name="mode" value={m.value} checked={current === m.value} onChange={() => setCurrent(m.value)} />
              <span className={s.optionTitle}>{m.title}</span>
              <span className={s.optionHint}>{m.hint}</span>
            </label>
          ))}
        </div>
      </fieldset>
      <div className={s.field}>
        <label className={s.label} htmlFor={inputId}>{current === 'register' ? 'Dominio que quieres registrar' : current === 'transfer' ? 'Dominio que quieres transferir' : 'Tu dominio'}</label>
        <div className={s.inline}>
          <input
            id={inputId}
            className={s.input}
            name="domain"
            type="text"
            inputMode="url"
            autoCapitalize="none"
            autoComplete="off"
            spellCheck={false}
            placeholder="mi-empresa.es"
            defaultValue={state.values?.domain ?? domain ?? ''}
            aria-invalid={!!error}
            aria-describedby={error ? `${inputId}-error` : undefined}
            required
          />
          <SubmitButton variant="small" pendingText="Comprobando…">{current === 'own' ? 'Usar este dominio' : 'Comprobar y añadir'}</SubmitButton>
        </div>
        {error && <span id={`${inputId}-error`} className={s.fieldError} role="alert">{error}</span>}
        {current === 'own' && <span className={s.muted}>Cuando el alojamiento esté listo te diremos qué servidores DNS poner en tu dominio.</span>}
        {current === 'transfer' && <span className={s.muted}>Te pediremos el código de transferencia (EPP) al confirmar el pedido. Lo da tu registrador actual.</span>}
      </div>
      {state.status === 'error' && state.message && <p className={s.error} role="alert">{state.message} {state.fallbackLink && <a href={state.fallbackLink.href}>{state.fallbackLink.label}</a>}</p>}
    </form>
  );
}
