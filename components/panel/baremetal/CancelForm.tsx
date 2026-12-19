'use client';
// Solicitud de cancelación (WHMCS AddCancelRequest): cuándo, motivo y confirmación. Acción sensible:
// el servidor exige haber confirmado la identidad en los últimos minutos.
import { useActionState } from 'react';
import { buttonClass, Notice } from '@/components/panel/ui';
import f from '@/components/panel/forms.module.css';
import { cancelServiceAction } from '@/server/baremetal/actions';
import type { CancelOk } from '@/server/baremetal/operations';
import type { ServiceRoute } from '@/server/baremetal/sections';
import { Feedback, useFormToken, type FormState } from './Feedback';

export function CancelForm({ serviceId, route, name, nextDueLabel, token: initialToken }: { serviceId: number; route: ServiceRoute; name: string; nextDueLabel: string; token: string }) {
  const [state, action, pending] = useActionState<FormState<CancelOk>, FormData>(cancelServiceAction, { ok: null });
  const token = useFormToken(initialToken, state);

  if (state.ok === true) {
    return (
      <Notice tone="success" title="Solicitud de cancelación enviada">
        {state.type === 'Immediate'
          ? 'Daremos de baja el servicio en cuanto revisemos la solicitud.'
          : `El servicio seguirá funcionando hasta el ${nextDueLabel} y después se dará de baja.`}{' '}
        Te enviaremos un email cuando esté hecho.
      </Notice>
    );
  }

  return (
    <form action={action} className={f.form} aria-label="Solicitar la cancelación">
      <input type="hidden" name="serviceId" value={serviceId} />
      <input type="hidden" name="route" value={route} />
      <input type="hidden" name="token" value={token} />
      <fieldset className={f.field} style={{ border: 0, padding: 0, margin: 0 }}>
        <legend className={f.label} style={{ marginBottom: 8 }}>¿Cuándo?</legend>
        <label className={f.check}>
          <input type="radio" name="type" value="End of Billing Period" defaultChecked />
          Al final del periodo pagado ({nextDueLabel})
        </label>
        <label className={f.check}>
          <input type="radio" name="type" value="Immediate" />
          Inmediatamente (no se devuelve lo pagado)
        </label>
      </fieldset>
      <label className={f.field}>
        <span className={f.label}>Motivo</span>
        <textarea className={f.textarea} name="reason" required minLength={5} maxLength={1000} placeholder="Cuéntanos por qué lo dejas: nos ayuda a mejorar." />
      </label>
      <label className={f.check}>
        <input type="checkbox" name="confirm" required />
        Quiero cancelar {name} y entiendo que se borrarán sus datos al darse de baja.
      </label>
      <div className={f.actions}>
        <button type="submit" className={buttonClass('danger')} disabled={pending}>{pending ? 'Enviando…' : 'Solicitar la cancelación'}</button>
      </div>
      <Feedback state={state} />
    </form>
  );
}
