'use client';
import { useActionState } from 'react';
import { registerAction } from '@/app/(site)/iniciar-sesion/actions';
import { initialAuthState } from './form-state';
import { useNextParam, useHardRedirect } from './hooks';
import s from './Login.module.css';

const COUNTRIES: [string, string][] = [
  ['ES', 'España'], ['PT', 'Portugal'], ['FR', 'Francia'], ['IT', 'Italia'], ['DE', 'Alemania'], ['AD', 'Andorra'],
  ['GB', 'Reino Unido'], ['IE', 'Irlanda'], ['NL', 'Países Bajos'], ['BE', 'Bélgica'], ['MX', 'México'], ['AR', 'Argentina'],
  ['CO', 'Colombia'], ['CL', 'Chile'], ['PE', 'Perú'], ['US', 'Estados Unidos'],
];

function Field({ name, label, type = 'text', autoComplete, required = true, error, value, optional }: { name: string; label: string; type?: string; autoComplete?: string; required?: boolean; error?: string; value?: string; optional?: boolean }) {
  return (
    <label className={s.field}>
      <span className={s.label}>{label}{optional && <span style={{ fontWeight: 400 }}> (opcional)</span>}</span>
      <input className={s.input} name={name} type={type} autoComplete={autoComplete} required={required} defaultValue={value} aria-invalid={!!error} aria-describedby={error ? `${name}-error` : undefined} />
      {error && <span id={`${name}-error`} className={s.fieldError}>{error}</span>}
    </label>
  );
}

export function RegisterForm() {
  const [state, action, pending] = useActionState(registerAction, initialAuthState);
  useHardRedirect(state);
  const next = useNextParam();
  const e = state.fieldErrors ?? {};
  const v = state.values ?? {};
  return (
    <form className={s.form} action={action} noValidate>
      <input type="hidden" name="next" value={next} />
      <div className={s.grid2}>
        <Field name="firstName" label="Nombre" autoComplete="given-name" error={e.firstName} value={v.firstName} />
        <Field name="lastName" label="Apellidos" autoComplete="family-name" error={e.lastName} value={v.lastName} />
      </div>
      <div className={s.grid2}>
        <Field name="companyName" label="Empresa" autoComplete="organization" required={false} optional error={e.companyName} value={v.companyName} />
        <Field name="taxId" label="NIF, NIE o CIF" error={e.taxId} value={v.taxId} />
      </div>
      <div className={s.grid2}>
        <Field name="email" label="Correo electrónico" type="email" autoComplete="email" error={e.email} value={v.email} />
        <Field name="phone" label="Teléfono" type="tel" autoComplete="tel" error={e.phone} value={v.phone} />
      </div>
      <Field name="address1" label="Dirección" autoComplete="street-address" error={e.address1} value={v.address1} />
      <div className={s.grid2}>
        <Field name="postcode" label="Código postal" autoComplete="postal-code" error={e.postcode} value={v.postcode} />
        <Field name="city" label="Población" autoComplete="address-level2" error={e.city} value={v.city} />
      </div>
      <div className={s.grid2}>
        <Field name="state" label="Provincia" autoComplete="address-level1" error={e.state} value={v.state} />
        <label className={s.field}>
          <span className={s.label}>País</span>
          <select className={`${s.input} ${s.select}`} name="country" autoComplete="country" defaultValue={v.country || 'ES'}>
            {COUNTRIES.map(([code, name]) => <option key={code} value={code}>{name}</option>)}
          </select>
        </label>
      </div>
      <Field name="password" label="Contraseña (mínimo 10 caracteres, con letras y números)" type="password" autoComplete="new-password" error={e.password} />
      <label className={s.check}>
        <input type="checkbox" name="acceptTerms" required aria-invalid={!!e.acceptTerms} />
        <span>Acepto el <a href="/aviso-legal/">aviso legal</a> y la <a href="/privacidad/">política de privacidad</a></span>
      </label>
      {e.acceptTerms && <span className={s.fieldError}>{e.acceptTerms}</span>}
      <label className={s.check}>
        <input type="checkbox" name="marketingOptIn" /> <span>Quiero recibir novedades y ofertas por correo</span>
      </label>
      {state.status === 'error' && state.message && (
        <p className={s.error} role="alert">
          {state.message} {state.fallbackLink && <a href={state.fallbackLink.href}>{state.fallbackLink.label}</a>}
        </p>
      )}
      <button className={s.submit} type="submit" disabled={pending}>{pending ? 'Creando la cuenta…' : 'Crear mi cuenta'}</button>
    </form>
  );
}
