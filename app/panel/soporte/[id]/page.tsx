import type { Metadata } from 'next';
import Link from 'next/link';
import { Paperclip } from 'lucide-react';
import { ButtonLink, Card, Notice, PageHeader, StatusBadge, uiStyles as s } from '@/components/panel/ui';
import { CloseTicketButton } from '@/components/panel/soporte/CloseTicketButton';
import { MessageBody } from '@/components/panel/soporte/MessageBody';
import { ReplyForm } from '@/components/panel/soporte/ReplyForm';
import { TicketsUnavailable, TicketWritesOff } from '@/components/panel/soporte/SupportFallback';
import { ticketLink } from '@/components/panel/soporte/ticket-link';
import st from '@/components/panel/soporte/soporte.module.css';
import { formatDateTime } from '@/lib/panel/format';
import { orNotFound, requireOwnedTicket } from '@/server/guards/ownership';
import { requirePanelContext } from '@/server/panel/context';
import { billing } from '@/server/providers';
import type { TicketDetail, TicketMessage } from '@/server/providers/billing/types';
import { providerErrorOf } from '@/server/soporte/errors';
import { isUnavailable, relatedInfo } from '@/server/soporte/data';
import { isClosed, messageToPlainText } from '@/server/soporte/rules';

export const metadata: Metadata = { title: 'Ticket' };

const PRIORITY: Record<string, string> = { low: 'Baja', medium: 'Media', high: 'Alta' };

const SENT: Record<string, { tone: 'success' | 'info'; text: string }> = {
  nuevo: { tone: 'success', text: 'Ticket enviado. Te avisaremos por correo cuando te respondamos.' },
  respuesta: { tone: 'success', text: 'Respuesta enviada.' },
  cerrado: { tone: 'info', text: 'Ticket cerrado. Si necesitas algo más, abre uno nuevo.' },
};

const ERRORS: Record<string, string> = {
  invalid: 'Revisa la respuesta: falta texto o un adjunto no se admite.',
  closed: 'Este ticket está cerrado. Si necesitas algo más, abre uno nuevo.',
  rate_limited: 'Has enviado muchos mensajes seguidos. Vuelve a probar dentro de un rato.',
  writes_disabled: 'Responder desde el panel todavía no está disponible.',
  unavailable: 'Responder desde el panel todavía no está disponible.',
  error: 'No se ha podido enviar. Inténtalo de nuevo en unos minutos.',
};

function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  return ((parts[0]?.[0] ?? '') + (parts[1]?.[0] ?? '')).toUpperCase() || '·';
}

function authorOf(m: TicketMessage): { name: string; role: string } {
  const name = messageToPlainText(m.authorName);
  return m.author === 'staff' ? { name: name || 'Equipo de Cloudin', role: 'Cloudin' } : { name: name || 'Tú', role: 'Cliente' };
}

// /panel/soporte/<id>/ · la conversación de un ticket propio: mensajes, adjuntos, responder y cerrar.
// Guarda: requireOwnedTicket (si el ticket no es del cliente de la sesión, 404 del panel).
export default async function TicketPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { id } = await params;
  const sp = await searchParams;
  const ctx = await requirePanelContext(`/panel/soporte/`);
  const crumbs = [{ href: '/panel/', label: 'Inicio' }, { href: '/panel/soporte/', label: 'Soporte' }, { label: 'Ticket' }];

  let ticket: TicketDetail;
  try {
    ticket = await orNotFound(requireOwnedTicket(ctx, id));
  } catch (error) {
    // `notFound()` de orNotFound sigue su camino; un fallo de WHMCS se pinta aquí sin datos del ticket.
    const provider = providerErrorOf(error);
    if (!provider) throw error;
    return (
      <div className={s.stack}>
        <PageHeader title="Ticket" crumbs={crumbs} />
        <Card flush><TicketsUnavailable unavailable={isUnavailable(provider)} message={provider.customerMessage} /></Card>
      </div>
    );
  }

  const closed = isClosed(ticket.status);
  const canWrite = billing().ticketWritesEnabled;
  const related = await relatedInfo(ctx, ticket.related);
  const sent = typeof sp.enviado === 'string' ? SENT[sp.enviado] : undefined;
  const errorCode = typeof sp.error === 'string' ? sp.error : null;
  const last = ticket.messages.length - 1;

  return (
    <div className={s.stack}>
      <PageHeader
        eyebrow={`Ticket #${ticket.tid}`}
        title={ticket.subject || '(sin asunto)'}
        crumbs={[...crumbs.slice(0, 2), { label: `#${ticket.tid}` }]}
        actions={<StatusBadge status={ticket.status} />}
      />

      {sent && <Notice tone={sent.tone}>{sent.text}</Notice>}
      {errorCode && <Notice tone="danger" title="No se ha podido completar">{ERRORS[errorCode] ?? ERRORS.error}</Notice>}

      <div className={st.layout}>
        <div className={s.stack}>
          <section aria-label="Conversación">
            <ol className={st.thread}>
              {ticket.messages.map((m, i) => {
                const who = authorOf(m);
                return (
                  <li key={`${m.replyId}-${i}`} id={i === last ? 'ultimo' : undefined} className={`${st.message} ${m.author === 'staff' ? st.messageStaff : ''}`} data-testid="ticket-message" data-author={m.author}>
                    <header className={st.messageHead}>
                      <span className={st.author}>
                        <span className={st.avatar} aria-hidden="true">{initials(who.name)}</span>
                        <span>{who.name} <span className={st.role}>· {who.role}</span></span>
                      </span>
                      <time className={st.when} dateTime={m.date ?? undefined}>{formatDateTime(m.date)}</time>
                    </header>
                    <MessageBody message={m.message} />
                    {m.attachments.length > 0 && (
                      <ul className={st.attachments} aria-label="Adjuntos">
                        {m.attachments.map(a => (
                          <li key={a.index}>
                            {/* Descarga directa (Route Handler): <a>, no <Link>. */}
                            <a className={st.attachment} href={`/panel/soporte/${ticket.ticketId}/adjuntos/${m.replyId}/${a.index}/`} download>
                              <Paperclip size={14} aria-hidden="true" /> {a.filename}
                            </a>
                          </li>
                        ))}
                      </ul>
                    )}
                  </li>
                );
              })}
            </ol>
          </section>

          <Card title={closed ? 'Ticket cerrado' : 'Responder'}>
            {closed ? (
              <div className={s.stack} style={{ gap: 12 }}>
                <p className={s.muted} style={{ margin: 0 }}>Este ticket está cerrado. Si el problema vuelve o necesitas algo más, abre uno nuevo y lo vemos.</p>
                <div>
                  <ButtonLink
                    href={ticketLink({
                      subject: `Sobre el ticket #${ticket.tid}: ${ticket.subject}`,
                      serviceId: ticket.related?.kind === 'service' && related ? ticket.related.id : undefined,
                      domainId: ticket.related?.kind === 'domain' && related ? ticket.related.id : undefined,
                    })}
                    variant="secondary"
                  >
                    Abrir un ticket nuevo
                  </ButtonLink>
                </div>
              </div>
            ) : canWrite ? (
              <ReplyForm ticketId={ticket.ticketId} />
            ) : (
              <TicketWritesOff what="Responder a un ticket" tid={ticket.tid} />
            )}
          </Card>
        </div>

        <aside className={st.aside} aria-label="Datos del ticket">
          <Card title="Detalles">
            <dl className={st.details}>
              {[
                { label: 'Estado', value: <StatusBadge status={ticket.status} /> },
                { label: 'Departamento', value: ticket.departmentName ?? '—' },
                { label: 'Prioridad', value: PRIORITY[ticket.priority.toLowerCase()] ?? ticket.priority },
                { label: 'Abierto', value: formatDateTime(ticket.date) },
                { label: 'Última actividad', value: formatDateTime(ticket.lastReply ?? ticket.date) },
                {
                  label: related?.kind === 'domain' ? 'Dominio' : 'Servicio',
                  value: related ? (related.href ? <Link href={related.href}>{related.label}</Link> : related.label) : 'Ninguno en concreto',
                },
              ].map(item => (
                <div key={item.label}>
                  <dt>{item.label}</dt>
                  <dd>{item.value}</dd>
                </div>
              ))}
            </dl>
          </Card>
          {!closed && canWrite && (
            <Card title="¿Ya está resuelto?">
              <p className={s.muted} style={{ margin: '0 0 12px' }}>Ciérralo y sabremos que todo va bien.</p>
              <CloseTicketButton ticketId={ticket.ticketId} />
            </Card>
          )}
        </aside>
      </div>
    </div>
  );
}
