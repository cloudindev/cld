'use client';
import { useActionState, useEffect, useState } from 'react';
import { buttonClass, Notice } from '@/components/panel/ui';
import f from '@/components/panel/forms.module.css';
import { checkViesAction, updateBillingDetailsAction, type ViesView } from '@/server/cuenta/actions/account';
import { IDLE, type ActionState } from '@/server/cuenta/state';
import { ActionNotice } from './ActionNotice';
import { reloadWithFlash } from './flash';
import { CountrySelect, Field } from './Field';
import s from './cuenta.module.css';

export interface BillingValues {
  firstName: string;
  lastName: string;
  companyName: string;
  taxId: string;
  address1: string;
  address2: string;
  city: string;
  state: string;
  postcode: string;
  country: string;
  phone: string;
}

/** Datos de facturación (WHMCS `UpdateClient`). El NIF-IVA europeo se comprueba en VIES. */
export function BillingDetailsForm({ initial, email, countries }: { initial: BillingValues; email: string; countries: { code: string; name: string }[] }) {
  const [state, save, saving] = useActionState<ActionState<ViesView | null>, FormData>(updateBillingDetailsAction, IDLE);
  const [vies, check, checking] = useActionState<ActionState<ViesView>, FormData>(checkViesAction, IDLE);
  const [values, setValues] = useState<BillingValues>(initial);
  useEffect(() => {
    if (state.status === 'ok') reloadWithFlash(state.data?.status === 'valid' ? `${state.message} NIF-IVA verificado en VIES (${state.data.queried}).` : state.message);
  }, [state]);
  const err = state.status === 'error' ? (state.fieldErrors ?? {}) : {};
  const v = values;

  return (
    <form action={save} className={f.form} noValidate onSubmit={e => setValues({ ...values, ...(Object.fromEntries(new FormData(e.currentTarget)) as Partial<BillingValues>) })}>
      <div className={f.field}>
        <span className={f.label}>Correo de acceso</span>
        <span className={s.readonly}>{email}</span>
        <span className={f.help}>Es con el que entras y donde recibes las facturas. Para cambiarlo, abre un ticket a Facturación.</span>
      </div>
      <div className={f.row}>
        <Field name="firstName" label="Nombre" defaultValue={v.firstName} error={err.firstName} required autoComplete="given-name" maxLength={60} />
        <Field name="lastName" label="Apellidos" defaultValue={v.lastName} error={err.lastName} required autoComplete="family-name" maxLength={80} />
      </div>
      <div className={f.row}>
        <Field name="companyName" label="Empresa" defaultValue={v.companyName} error={err.companyName} autoComplete="organization" maxLength={120} />
        <div className={f.field}>
          <div className={s.inline}>
            <Field name="taxId" label="NIF, NIE, CIF o NIF-IVA" defaultValue={v.taxId} error={err.taxId} required help="En España, obligatorio. Para empresas de otros países de la UE, el NIF-IVA se comprueba en VIES." maxLength={30} />
            <button type="submit" formAction={check} formNoValidate className={buttonClass('secondary', true)} disabled={checking}>{checking ? 'Comprobando…' : 'Comprobar en VIES'}</button>
          </div>
        </div>
      </div>
      {vies.status === 'ok' && vies.data && <Notice tone="success" title="NIF-IVA válido en VIES">{vies.data.queried}{vies.data.name ? ` · ${vies.data.name}` : ''}</Notice>}
      {vies.status === 'error' && <Notice tone="warning">{vies.message}</Notice>}
      <div className={f.row}>
        <Field name="address1" label="Dirección" defaultValue={v.address1} error={err.address1} required autoComplete="address-line1" maxLength={120} />
        <Field name="address2" label="Piso, puerta…" defaultValue={v.address2} error={err.address2} autoComplete="address-line2" maxLength={120} />
      </div>
      <div className={f.row}>
        <Field name="postcode" label="Código postal" defaultValue={v.postcode} error={err.postcode} required autoComplete="postal-code" maxLength={12} />
        <Field name="city" label="Población" defaultValue={v.city} error={err.city} required autoComplete="address-level2" maxLength={80} />
      </div>
      <div className={f.row}>
        <Field name="state" label="Provincia" defaultValue={v.state} error={err.state} required autoComplete="address-level1" maxLength={80} />
        <CountrySelect defaultValue={v.country} error={err.country} options={countries} />
      </div>
      <div className={f.row}>
        <Field name="phone" label="Teléfono" type="tel" defaultValue={v.phone} error={err.phone} autoComplete="tel" inputMode="tel" maxLength={30} />
        <span />
      </div>
      <ActionNotice state={state.status === 'ok' ? IDLE : state} />
      <div className={f.actions}>
        <button type="submit" className={buttonClass('primary')} disabled={saving}>{saving ? 'Guardando…' : 'Guardar datos'}</button>
        <span className={f.help}>Los cambios se aplican a las próximas facturas; las ya emitidas no cambian.</span>
      </div>
    </form>
  );
}
