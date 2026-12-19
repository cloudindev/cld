import { ExternalLink, Phone } from 'lucide-react';
import { buttonClass, EmptyState, ErrorState, Notice } from '@/components/panel/ui';
import { SUPPORT_PHONE, whmcsSupportLinks } from '@/server/soporte/data';

/**
 * Alternativas cuando los tickets no se pueden usar desde el panel: la credencial de WHMCS aún no tiene
 * permiso (GetTickets, OpenTicket…) o las escrituras están apagadas. Nunca un botón que no funciona:
 * se enlaza al área de clientes de WHMCS (donde el cliente inicia sesión aparte) y al teléfono.
 * El aviso genérico `WritesDisabledNotice` no sirve aquí: manda a abrir un ticket.
 */

function Alternatives({ href, label }: { href: string; label: string }) {
  return (
    <span style={{ display: 'inline-flex', flexWrap: 'wrap', gap: 8, justifyContent: 'center' }}>
      <a href={href} className={buttonClass('primary')} target="_blank" rel="noopener noreferrer">
        <ExternalLink size={16} aria-hidden="true" /> {label}
      </a>
      <a href={SUPPORT_PHONE.href} className={buttonClass('secondary')}>
        <Phone size={16} aria-hidden="true" /> {SUPPORT_PHONE.label}
      </a>
    </span>
  );
}

/** Lectura no disponible (lista o ficha). */
export function TicketsUnavailable({ unavailable, message, tid }: { unavailable: boolean; message?: string; tid?: string }) {
  const links = whmcsSupportLinks();
  const href = tid ? links.ticket(tid) : links.list;
  if (!unavailable) return <ErrorState message={message} action={<Alternatives href={href} label="Ver tickets en el área de clientes" />} />;
  return (
    <EmptyState
      title="Tus tickets todavía no se pueden ver desde aquí"
      text="Estamos terminando de conectar el soporte con el panel. Mientras tanto, puedes consultarlos y abrir nuevos en el área de clientes de siempre, o llamarnos de lunes a viernes, de 9 a 18 h."
      action={<Alternatives href={href} label="Ir al área de clientes" />}
    />
  );
}

/** Escrituras apagadas (WHMCS_WRITE_ENABLED=false): abrir y responder aún no van por el panel. */
export function TicketWritesOff({ what, tid }: { what: string; tid?: string }) {
  const links = whmcsSupportLinks();
  return (
    <Notice tone="warning" title="Todavía no disponible desde el panel">
      <p style={{ margin: '0 0 10px' }}>{what} aún no se puede hacer desde aquí. Hazlo en el área de clientes de siempre o llámanos al {SUPPORT_PHONE.label} (de lunes a viernes, de 9 a 18 h).</p>
      <a href={tid ? links.ticket(tid) : links.open} className={buttonClass('secondary', true)} target="_blank" rel="noopener noreferrer">
        <ExternalLink size={14} aria-hidden="true" /> {tid ? 'Abrir este ticket en el área de clientes' : 'Abrir el ticket en el área de clientes'}
      </a>
    </Notice>
  );
}
