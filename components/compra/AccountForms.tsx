'use client';
// Paso «Tu cuenta» de la compra: entrar con la cuenta de cliente (WHMCS ValidateLogin) o crearla (AddClient).
// Usan los flujos de acceso de server/auth/flows.ts a través de las acciones de /comprar/ y, al terminar,
// van a la revisión del pedido con una carga completa.
import { useActionState, useState } from 'react';
import { checkoutLoginAction, checkoutRegisterAction } from '@/app/(site)/comprar/actions';
import { useHardRedirect } from '@/components/login/hooks';
import { initialCheckoutState } from './form-state';
import { withHardRedirect } from './hard-redirect';
import { SubmitButton } from './SubmitButton';
import s from './Checkout.module.css';

const COUNTRIES: [string, string][] = [
  ['ES', 'España'], ['PT', 'Portugal'], ['FR', 'Francia'], ['IT', 'Italia'], ['DE', 'Alemania'], ['AD', 'Andorra'],
  ['GB', 'Reino Unido'], ['IE', 'Irlanda'], ['NL', 'Países Bajos'], ['BE', 'Bélgica'], ['MX', 'México'], ['AR', 'Argentina'],
  ['CO', 'Colombia'], ['CL', 'Chile'], ['PE', 'Perú'], ['US', 'Estados Unidos'],
];

function Field({ name, label, type = 'text', autoComplete, error, value, optional, hint }: { name: string; label: string; type?: string; autoComplete?: string; error?: string; value?: string; optional?: boolean; hint?: string }) {
  const id = `reg-${name}`;
  const describedBy = [error ? `${id}-error` : null, hint ? `${id}-hint` : null].filter(Boolean).join(' ') || undefined;
  return (
    <div className={s.field}>
      <label className={s.label} htmlFor={id}>{label}{optional && <span style={{ fontWeight: 400 }}> (opcional)</span>}</label>
      <input id={id} className={s.input} name={name} type={type} autoComplete={autoComplete} required={!optional} defaultValue={value} aria-invalid={!!error} aria-describedby={describedBy} />
      {hint && <span id={`${id}-hint`} className={s.muted}>{hint}</span>}
      {error && <span id={`${id}-error`} className={s.fieldError}>{error}</span>}
    </div>
  );
}

function FormError({ message, link }: { message?: string; link?: { label: string; href: string } }) {
  if (!message) return null;
  return <p className={s.error} role="alert">{message} {link && <a href={link.href}>{link.label}</a>}</p>;
}

export function CheckoutLoginForm() {
  const [state, action] = useActionState(withHardRedirect(checkoutLoginAction, prev => prev), initialCheckoutState);
  const [show, setShow] = useState(false);
  useHardRedirect(state);
  return (
    <form className={s.form} action={action} aria-label="Entrar con tu cuenta">
      <div className={s.field}>
        <label className={s.label} htmlFor="login-email">Correo electrónico</label>
        <input id="login-email" className={s.input} type="email" name="email" autoComplete="username" required defaultValue={state.values?.email} aria-invalid={!!state.fieldErrors?.email} />
        {state.fieldErrors?.email && <span className={s.fieldError}>{state.fieldErrors.email}</span>}
      </div>
      <div className={s.field}>
        <label className={s.label} htmlFor="login-password">Contraseña</label>
        <span className={s.inline}>
          <input id="login-password" className={s.input} type={show ? 'text' : 'password'} name="password" autoComplete="current-password" required />
          <button type="button" className={s.btnGhost} onClick={() => setShow(v => !v)} aria-pressed={show}>{show ? 'Ocultar' : 'Mostrar'}</button>
        </span>
        <a className={s.muted} href="/recuperar/">¿Has olvidado tu contraseña?</a>
      </div>
      <label className={s.check}><input type="checkbox" name="remember" /> <span>Recordarme en este dispositivo</span></label>
      <FormError message={state.status === 'error' ? state.message : undefined} link={state.fallbackLink} />
      <SubmitButton pendingText="Entrando…" block>Entrar y continuar</SubmitButton>
    </form>
  );
}

export function CheckoutRegisterForm() {
  const [state, action] = useActionState(withHardRedirect(checkoutRegisterAction, prev => prev), initialCheckoutState);
  useHardRedirect(state);
  const e = state.fieldErrors ?? {};
  const v = state.values ?? {};
  return (
    <form className={s.form} action={action} noValidate aria-label="Crear tu cuenta">
      <div className={s.grid2}>
        <Field name="firstName" label="Nombre" autoComplete="given-name" error={e.firstName} value={v.firstName} />
        <Field name="lastName" label="Apellidos" autoComplete="family-name" error={e.lastName} value={v.lastName} />
      </div>
      <div className={s.grid2}>
        <Field name="companyName" label="Empresa" autoComplete="organization" optional error={e.companyName} value={v.companyName} />
        <Field name="taxId" label="NIF, NIE, CIF o NIF-IVA" error={e.taxId} value={v.taxId} hint="Sale en tus facturas." />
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
        <div className={s.field}>
          <label className={s.label} htmlFor="reg-country">País</label>
          <select id="reg-country" className={s.select} name="country" autoComplete="country" defaultValue={v.country || 'ES'}>
            {COUNTRIES.map(([code, name]) => <option key={code} value={code}>{name}</option>)}
          </select>
        </div>
      </div>
      <Field name="password" label="Contraseña (mínimo 10 caracteres, con letras y números)" type="password" autoComplete="new-password" error={e.password} />
      <label className={s.check}>
        <input type="checkbox" name="acceptTerms" required aria-invalid={!!e.acceptTerms} />
        <span>Acepto el <a href="/aviso-legal/" target="_blank" rel="noopener">aviso legal</a> y la <a href="/privacidad/" target="_blank" rel="noopener">política de privacidad</a></span>
      </label>
      {e.acceptTerms && <span className={s.fieldError}>{e.acceptTerms}</span>}
      <label className={s.check}><input type="checkbox" name="marketingOptIn" /> <span>Quiero recibir novedades y ofertas por correo</span></label>
      <FormError message={state.status === 'error' ? state.message : undefined} link={state.fallbackLink} />
      <SubmitButton pendingText="Creando la cuenta…" block>Crear mi cuenta y continuar</SubmitButton>
    </form>
  );
}
