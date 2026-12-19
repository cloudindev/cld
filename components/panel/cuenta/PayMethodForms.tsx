'use client';
import { startTransition, useActionState, useEffect, useState } from 'react';
import { buttonClass, Notice } from '@/components/panel/ui';
import f from '@/components/panel/forms.module.css';
import { addBankAccountAction, finishCardSetupAction, startCardSetupAction, type CardSetupStart } from '@/server/cuenta/actions/billing';
import { IDLE, type ActionState } from '@/server/cuenta/state';
import { ActionNotice } from './ActionNotice';
import { reloadWithFlash } from './flash';
import { CardEntry } from './CardEntry';
import { Field } from './Field';
import s from './cuenta.module.css';

/** Añadir tarjeta: SetupIntent de Stripe → Elements en el navegador → token guardado en WHMCS. */
export function AddCardForm({ mode, publishableKey, resumeSetupIntent }: { mode: 'stripe' | 'mock' | 'off'; publishableKey: string | null; resumeSetupIntent: string | null }) {
  const [started, start, starting] = useActionState<ActionState<CardSetupStart>, FormData>(startCardSetupAction, IDLE);
  const [finished, finish, finishing] = useActionState<ActionState, FormData>(finishCardSetupAction, IDLE);
  const [open, setOpen] = useState(false);
  const [setDefault, setSetDefault] = useState(true);

  useEffect(() => {
    if (started.status === 'ok') setOpen(true);
  }, [started]);
  useEffect(() => {
    if (finished.status === 'ok') reloadWithFlash(finished.message, window.location.pathname);
  }, [finished]);
  useEffect(() => {
    if (!resumeSetupIntent) return;
    const form = new FormData();
    form.set('setupIntentId', resumeSetupIntent);
    form.set('setDefault', 'true');
    startTransition(() => finish(form));
  }, [resumeSetupIntent, finish]);

  if (mode === 'off') {
    return <Notice tone="info" title="Tarjetas: todavía no disponible">Guardar una tarjeta desde el panel se activará cuando conectemos la pasarela de pago. Mientras tanto puedes pagar tus facturas por transferencia o domiciliación.</Notice>;
  }
  const data = started.status === 'ok' ? started.data : undefined;
  return (
    <div className={s.section}>
      {open && data ? (
        <>
          <label className={f.check}>
            <input type="checkbox" checked={setDefault} onChange={e => setSetDefault(e.target.checked)} /> Usarla como forma de pago predeterminada
          </label>
          <CardEntry
            mode={mode}
            kind="setup"
            clientSecret={data.clientSecret}
            intentId={data.setupIntentId}
            publishableKey={data.publishableKey ?? publishableKey}
            submitLabel={finishing ? 'Guardando…' : 'Guardar tarjeta'}
            returnUrl={typeof window === 'undefined' ? '' : `${window.location.origin}/panel/formas-de-pago/`}
            onConfirmed={id => {
              const form = new FormData();
              form.set('setupIntentId', id);
              form.set('setDefault', setDefault ? 'true' : 'false');
              startTransition(() => finish(form));
            }}
            onCancel={() => setOpen(false)}
          />
        </>
      ) : (
        <form action={start}>
          <button type="submit" className={buttonClass('primary')} disabled={starting}>{starting ? 'Preparando…' : 'Añadir tarjeta'}</button>
        </form>
      )}
      <ActionNotice state={started.status === 'ok' ? IDLE : started} />
      <ActionNotice state={finished.status === 'ok' ? IDLE : finished} />
    </div>
  );
}

/** Añadir cuenta bancaria para domiciliación SEPA (IBAN validado; va directo a WHMCS). */
export function AddBankAccountForm({ holder }: { holder: string }) {
  const [state, save, saving] = useActionState<ActionState, FormData>(addBankAccountAction, IDLE);
  const [values, setValues] = useState<Record<string, string>>({ accountHolder: holder, iban: '', bankName: '' });
  useEffect(() => {
    if (state.status === 'ok') reloadWithFlash(state.message);
  }, [state]);
  const err = state.status === 'error' ? (state.fieldErrors ?? {}) : {};
  return (
    <form action={save} className={f.form} noValidate onSubmit={e => setValues(Object.fromEntries(new FormData(e.currentTarget)) as Record<string, string>)}>
      <div className={f.row}>
        <Field name="accountHolder" label="Titular de la cuenta" defaultValue={values.accountHolder} error={err.accountHolder} required maxLength={120} autoComplete="name" />
        <Field name="bankName" label="Banco" defaultValue={values.bankName} error={err.bankName} maxLength={80} />
      </div>
      <Field name="iban" label="IBAN" defaultValue={values.iban} error={err.iban} required maxLength={42} placeholder="ES00 0000 0000 0000 0000 0000" help="Lo comprobamos antes de guardarlo. Después solo verás los 4 últimos dígitos." />
      <label className={f.check}><input type="checkbox" name="setDefault" defaultChecked={false} /> Usarla como forma de pago predeterminada</label>
      <label className={f.check} style={{ alignItems: 'flex-start' }}>
        <input type="checkbox" name="mandate" required style={{ marginTop: 3 }} />
        <span>Autorizo a Cloudin Hosting S.L. a cargar en esta cuenta mis facturas (orden de domiciliación SEPA). Puedo pedir la devolución de un cargo en las 8 semanas siguientes.</span>
      </label>
      {err.mandate && <span className={f.error}>{err.mandate}</span>}
      <ActionNotice state={state.status === 'ok' ? IDLE : state} />
      <div className={f.actions}>
        <button type="submit" className={buttonClass('primary')} disabled={saving}>{saving ? 'Guardando…' : 'Guardar cuenta'}</button>
      </div>
    </form>
  );
}
