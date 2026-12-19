'use client';
import { useActionState, useEffect, useState } from 'react';
import { buttonClass } from '@/components/panel/ui';
import f from '@/components/panel/forms.module.css';
import { saveContactAction } from '@/server/cuenta/actions/account';
import { IDLE, type ActionState } from '@/server/cuenta/state';
import { ActionNotice } from './ActionNotice';
import { reloadWithFlash } from './flash';
import { CountrySelect, Field } from './Field';
import type { BillingValues } from './BillingDetailsForm';
import s from './cuenta.module.css';

export interface ContactValues extends BillingValues {
  email: string;
  emailGeneral: boolean;
  emailInvoices: boolean;
  emailDomains: boolean;
  emailProducts: boolean;
  emailSupport: boolean;
}

const PREFS: { key: keyof ContactValues; label: string }[] = [
  { key: 'emailInvoices', label: 'Facturas' },
  { key: 'emailGeneral', label: 'Avisos generales' },
  { key: 'emailProducts', label: 'Servicios' },
  { key: 'emailDomains', label: 'Dominios' },
  { key: 'emailSupport', label: 'Soporte' },
];

/** Alta o edición de un contacto (WHMCS `AddContact` / `UpdateContact`). */
export function ContactForm({ contactId, initial, countries }: { contactId?: number; initial: ContactValues; countries: { code: string; name: string }[] }) {
  const [state, save, saving] = useActionState<ActionState<{ contactId: number }>, FormData>(saveContactAction, IDLE);
  const [values, setValues] = useState(initial);
  useEffect(() => {
    if (state.status === 'ok') reloadWithFlash(state.message, contactId ? undefined : '/panel/cuenta/contactos/');
  }, [state, contactId]);
  const err = state.status === 'error' ? (state.fieldErrors ?? {}) : {};
  const v = values;
  return (
    <form
      action={save}
      className={f.form}
      noValidate
      onSubmit={e => {
        const fd = new FormData(e.currentTarget);
        const next = { ...values, ...(Object.fromEntries(fd) as Partial<ContactValues>) };
        for (const p of PREFS) (next as Record<string, unknown>)[p.key] = fd.get(p.key) === 'on';
        setValues(next);
      }}
    >
      {contactId && <input type="hidden" name="contactId" value={contactId} />}
      <div className={f.row}>
        <Field name="firstName" label="Nombre" defaultValue={v.firstName} error={err.firstName} required maxLength={60} />
        <Field name="lastName" label="Apellidos" defaultValue={v.lastName} error={err.lastName} required maxLength={80} />
      </div>
      <div className={f.row}>
        <Field name="email" label="Correo electrónico" type="email" defaultValue={v.email} error={err.email} required maxLength={150} autoComplete="off" />
        <Field name="phone" label="Teléfono" type="tel" defaultValue={v.phone} error={err.phone} inputMode="tel" maxLength={30} />
      </div>
      <div className={f.row}>
        <Field name="companyName" label="Empresa" defaultValue={v.companyName} error={err.companyName} maxLength={120} />
        <Field name="taxId" label="NIF / NIF-IVA" defaultValue={v.taxId} error={err.taxId} maxLength={30} />
      </div>
      <div className={f.row}>
        <Field name="address1" label="Dirección" defaultValue={v.address1} error={err.address1} required maxLength={120} />
        <Field name="address2" label="Piso, puerta…" defaultValue={v.address2} error={err.address2} maxLength={120} />
      </div>
      <div className={f.row}>
        <Field name="postcode" label="Código postal" defaultValue={v.postcode} error={err.postcode} required maxLength={12} />
        <Field name="city" label="Población" defaultValue={v.city} error={err.city} required maxLength={80} />
      </div>
      <div className={f.row}>
        <Field name="state" label="Provincia" defaultValue={v.state} error={err.state} required maxLength={80} />
        <CountrySelect defaultValue={v.country} error={err.country} options={countries} />
      </div>
      <fieldset className={s.fieldset}>
        <legend className={s.legend}>Avisos por correo que recibe este contacto</legend>
        <div className={s.checks}>
          {PREFS.map(p => (
            <label key={p.key} className={f.check}>
              <input type="checkbox" name={p.key} defaultChecked={!!v[p.key]} /> {p.label}
            </label>
          ))}
        </div>
      </fieldset>
      <ActionNotice state={state.status === 'ok' ? IDLE : state} />
      <div className={f.actions}>
        <button type="submit" className={buttonClass('primary')} disabled={saving}>{saving ? 'Guardando…' : contactId ? 'Guardar contacto' : 'Crear contacto'}</button>
      </div>
    </form>
  );
}
