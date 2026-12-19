'use client';
// Botón «Añadir» de un resultado de la búsqueda de dominios (registro o transferencia).
import { useActionState } from 'react';
import { addDomainAction } from '@/app/(site)/comprar/actions';
import { initialCheckoutState } from './form-state';
import { withHardRedirect } from './hard-redirect';
import { SubmitButton } from './SubmitButton';
import s from './Checkout.module.css';

export function AddDomainForm({ domain, action, label }: { domain: string; action: 'register' | 'transfer'; label: string }) {
  const [state, formAction] = useActionState(withHardRedirect(addDomainAction, prev => prev), initialCheckoutState);
  return (
    <form action={formAction}>
      <input type="hidden" name="domain" value={domain} />
      <input type="hidden" name="action" value={action} />
      <SubmitButton variant="small" pendingText="Añadiendo…" ariaLabel={`${label} ${domain}`}>{label}</SubmitButton>
      {state.status === 'error' && state.message && <p className={s.fieldError} role="alert" style={{ marginTop: 6, maxWidth: 260 }}>{state.message}</p>}
    </form>
  );
}
