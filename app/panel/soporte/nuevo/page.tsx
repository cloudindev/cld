import type { Metadata } from 'next';
import { Card, Notice, PageHeader, uiStyles as s } from '@/components/panel/ui';
import { TicketForm } from '@/components/panel/soporte/TicketForm';
import { TicketsUnavailable, TicketWritesOff } from '@/components/panel/soporte/SupportFallback';
import { requirePanelContext } from '@/server/panel/context';
import { billing } from '@/server/providers';
import { loadDepartments, relatedOptions, resolvePrefill } from '@/server/soporte/data';

export const metadata: Metadata = { title: 'Abrir un ticket' };

const ERRORS: Record<string, string> = {
  invalid: 'Revisa los datos: falta algo o un adjunto no se admite.',
  rate_limited: 'Has enviado muchos tickets seguidos. Vuelve a probar dentro de un rato.',
  writes_disabled: 'Abrir tickets desde el panel todavía no está disponible.',
  unavailable: 'Abrir tickets desde el panel todavía no está disponible.',
  error: 'No se ha podido enviar. Inténtalo de nuevo en unos minutos.',
};

// /panel/soporte/nuevo/ · abrir un ticket. Acepta ?servicio=, ?dominio=, ?asunto= y ?departamento=
// (los genera openTicketHref / ticketLink). El servicio y el dominio pasan por el guarda de propiedad antes
// de preseleccionarse; al enviar se vuelven a comprobar en el servidor.
export default async function NewTicketPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const ctx = await requirePanelContext('/panel/soporte/nuevo/');
  const params = await searchParams;
  const canWrite = billing().ticketWritesEnabled;
  const crumbs = [{ href: '/panel/', label: 'Inicio' }, { href: '/panel/soporte/', label: 'Soporte' }, { label: 'Nuevo ticket' }];
  const header = <PageHeader title="Abrir un ticket" description="Cuéntanos qué necesitas. Te respondemos de lunes a viernes, de 9 a 18 h, y te avisamos por correo." crumbs={crumbs} />;

  if (!canWrite) {
    return (
      <div className={s.stack}>
        {header}
        <TicketWritesOff what="Abrir un ticket" />
      </div>
    );
  }

  const [depts, related] = await Promise.all([loadDepartments(), relatedOptions(ctx)]);
  if (!depts.ok || depts.data.length === 0) {
    return (
      <div className={s.stack}>
        {header}
        <Card flush>
          <TicketsUnavailable unavailable={!depts.ok ? depts.unavailable : true} message={!depts.ok ? depts.message : undefined} />
        </Card>
      </div>
    );
  }

  const prefill = await resolvePrefill(ctx, params, depts.data);
  const errorCode = typeof params.error === 'string' ? params.error : null;

  return (
    <div className={s.stack}>
      {header}
      {errorCode && <Notice tone="danger" title="No se ha podido enviar">{ERRORS[errorCode] ?? ERRORS.error}</Notice>}
      {prefill.relatedRejected && (
        <Notice tone="warning">El servicio o dominio del enlace no está en tu cuenta. Elige uno de la lista o deja «Ninguno en concreto».</Notice>
      )}
      <Card>
        <TicketForm
          departments={depts.data}
          related={related.ok ? related.data : []}
          relatedUnavailable={!related.ok}
          prefill={{ related: prefill.related, subject: prefill.subject, departmentId: prefill.departmentId }}
        />
      </Card>
    </div>
  );
}
