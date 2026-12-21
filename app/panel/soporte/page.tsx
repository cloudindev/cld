import type { Metadata } from 'next';
import Link from 'next/link';
import { ExternalLink, LifeBuoy, MessageSquarePlus } from 'lucide-react';
import { buttonClass, ButtonLink, Card, DataTable, EmptyState, PageHeader, StatusBadge, uiStyles as s } from '@/components/panel/ui';
import { TicketsUnavailable } from '@/components/panel/soporte/SupportFallback';
import st from '@/components/panel/soporte/soporte.module.css';
import { formatDate, formatDateTime } from '@/lib/panel/format';
import { requirePanelContext } from '@/server/panel/context';
import { billing } from '@/server/providers';
import type { TicketSummary } from '@/server/providers/billing/types';
import { loadTickets, SUPPORT_PHONE, whmcsSupportLinks } from '@/server/soporte/data';
import { applyFilter, countByFilter, FILTER_LABEL, filterOfStatus, parseFilter, TICKET_FILTERS, type TicketFilter } from '@/server/soporte/rules';

export const metadata: Metadata = { title: 'Soporte' };

const EMPTY_TEXT: Record<TicketFilter, { title: string; text: string }> = {
  todos: { title: 'Todavía no has abierto ningún ticket', text: 'Si necesitas ayuda con un servicio, un dominio o una factura, abre un ticket y te respondemos de lunes a viernes, de 9 a 18 h.' },
  abiertos: { title: 'No tienes tickets pendientes de respuesta', text: 'Cuando abras uno o nos respondas, lo verás aquí hasta que te contestemos.' },
  respondidos: { title: 'No hay respuestas nuevas', text: 'Cuando te respondamos un ticket, aparecerá aquí.' },
  cerrados: { title: 'No tienes tickets cerrados', text: 'Los tickets resueltos se guardan aquí.' },
};

// /panel/soporte/ · lista de tickets del cliente con filtros (?estado=abiertos|respondidos|cerrados).
// Área «soporte» (docs/panel/areas.md). El clientId sale de la sesión; WHMCS GetTickets por cliente.
// Los enlaces de la lista no se precargan: cada ficha es un GetTicket a WHMCS (por el reenviador).
export default async function SupportPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const ctx = await requirePanelContext('/panel/soporte/');
  const filter = parseFilter((await searchParams).estado);
  const loaded = await loadTickets(ctx);
  const canWrite = billing().ticketWritesEnabled;
  const links = whmcsSupportLinks();

  const actions = canWrite ? (
    <ButtonLink href="/panel/soporte/nuevo/"><MessageSquarePlus size={16} aria-hidden="true" /> Abrir un ticket</ButtonLink>
  ) : (
    <a href={links.open} className={buttonClass('primary')} target="_blank" rel="noopener noreferrer"><ExternalLink size={16} aria-hidden="true" /> Abrir un ticket en el área de clientes</a>
  );

  return (
    <div className={s.stack}>
      <PageHeader
        title="Soporte"
        description="Tus tickets con el equipo de Cloudin. Te respondemos de lunes a viernes, de 9 a 18 h."
        crumbs={[{ href: '/panel/', label: 'Inicio' }, { label: 'Soporte' }]}
        actions={actions}
      />

      {!loaded.ok ? (
        <Card flush>
          <TicketsUnavailable unavailable={loaded.unavailable} message={loaded.message} />
        </Card>
      ) : (
        <TicketList tickets={loaded.data} filter={filter} canWrite={canWrite} />
      )}

      <div className={`${s.grid} ${s.grid3}`}>
        <Card title="¿Es urgente?">
          <p className={s.muted} style={{ marginBottom: 14 }}>Si algo está caído, llámanos y dinos tu número de ticket.</p>
          <a href={SUPPORT_PHONE.href} className={buttonClass('secondary')}>{SUPPORT_PHONE.label}</a>
        </Card>
        <Card title="Guías y tutoriales">
          <p className={s.muted} style={{ marginBottom: 14 }}>Respuestas rápidas sobre correo, WordPress, dominios y más.</p>
          <a href="/academy/" target="_blank" rel="noopener" className={buttonClass('secondary')}><LifeBuoy size={16} aria-hidden="true" /> Cloudin Academy</a>
        </Card>
        <Card title="Facturas y pagos">
          <p className={s.muted} style={{ marginBottom: 14 }}>Para dudas de una factura, elige el departamento de facturación.</p>
          <ButtonLink href="/panel/facturas/" variant="secondary">Ver mis facturas</ButtonLink>
        </Card>
      </div>
    </div>
  );
}

function TicketList({ tickets, filter, canWrite }: { tickets: TicketSummary[]; filter: TicketFilter; canWrite: boolean }) {
  const counts = countByFilter(tickets);
  const rows = applyFilter(tickets, filter);
  const empty = EMPTY_TEXT[filter];
  return (
    <Card title="Tus tickets" flush>
      <nav aria-label="Filtrar tickets por estado" className={st.filterBar}>
        <ul className={st.filters}>
          {TICKET_FILTERS.map(f => (
            <li key={f}>
              <Link prefetch={false} href={f === 'todos' ? '/panel/soporte/' : `/panel/soporte/?estado=${f}`} className={st.filter} aria-current={f === filter ? 'page' : undefined} data-testid={`filter-${f}`}>
                {FILTER_LABEL[f]} <span className={st.filterCount}>{counts[f]}</span>
              </Link>
            </li>
          ))}
        </ul>
      </nav>
      {rows.length === 0 ? (
        <EmptyState
          title={empty.title}
          text={empty.text}
          action={filter === 'todos' && canWrite ? <ButtonLink href="/panel/soporte/nuevo/">Abrir un ticket</ButtonLink> : undefined}
        />
      ) : (
        <DataTable
          caption={`Tickets: ${FILTER_LABEL[filter].toLowerCase()}`}
          rows={rows}
          rowKey={t => t.ticketId}
          columns={[
            {
              key: 'subject',
              label: 'Ticket',
              primary: true,
              render: t => (
                <>
                  <Link prefetch={false} href={`/panel/soporte/${t.ticketId}/`} className={st.ticketSubject}>{t.subject || '(sin asunto)'}</Link>
                  {filterOfStatus(t.status) === 'respondidos' && <span className={st.newReply}>Respuesta nueva</span>}
                  <div className={st.ticketMeta}>#{t.tid}{t.departmentName ? ` · ${t.departmentName}` : ''}</div>
                </>
              ),
            },
            { key: 'status', label: 'Estado', render: t => <StatusBadge status={t.status} /> },
            { key: 'last', label: 'Última actividad', nowrap: true, render: t => <time dateTime={t.lastReply ?? t.date ?? undefined}>{formatDateTime(t.lastReply ?? t.date)}</time> },
            { key: 'opened', label: 'Abierto', nowrap: true, render: t => formatDate(t.date) },
          ]}
        />
      )}
    </Card>
  );
}
