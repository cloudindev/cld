'use client';
import { useEffect, useState } from 'react';
import { ButtonLink, Notice } from '@/components/panel/ui';
import { confirmHref, type ActionState } from '@/server/cuenta/state';
import { ticketLink } from '@/components/panel/soporte/ticket-link';

/**
 * Respuesta de una Server Action del área «cuenta»: hecho, error, «todavía no disponible» (interruptor o
 * permiso de WHMCS) o «confirma que eres tú» (enlace a /panel/confirmar/ que vuelve a esta página).
 */
export function ActionNotice<T>({ state }: { state: ActionState<T> }) {
  const [here, setHere] = useState('/panel/');
  useEffect(() => setHere(window.location.pathname + window.location.search), []);
  if (state.status === 'idle') return null;
  if (state.status === 'ok') return <Notice tone="success">{state.message}</Notice>;
  if (state.status === 'error') return <Notice tone="danger">{state.message}</Notice>;
  if (state.status === 'disabled') {
    return (
      <Notice tone="warning" title="Todavía no disponible desde el panel">
        <p style={{ margin: '0 0 8px' }}>{state.message}</p>
        <ButtonLink href={ticketLink({ department: 'facturacion' })} variant="secondary" small>Abrir ticket</ButtonLink>
      </Notice>
    );
  }
  return (
    <Notice tone="info" title="Confirma que eres tú">
      <p style={{ margin: '0 0 8px' }}>{state.message} Después vuelve a pulsar el botón.</p>
      <ButtonLink href={confirmHref(here)} variant="primary" small>Confirmar identidad</ButtonLink>
    </Notice>
  );
}
