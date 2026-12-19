import { ticketCountsFor } from '@/server/soporte/data';
import type { PanelContext } from '@/server/panel/context';
import st from './soporte.module.css';

/**
 * Contador del menú «Soporte»: tickets con respuesta de Cloudin que esperan al cliente («Respondido»).
 * Va dentro de un <Suspense> en el layout para no retrasar el panel; si WHMCS no responde, no pinta nada.
 */
export async function SupportNavBadge({ ctx }: { ctx: PanelContext }) {
  const counts = await ticketCountsFor(ctx);
  if (!counts || counts.answered === 0) return null;
  const n = counts.answered;
  return (
    <span className={st.navBadge} data-testid="support-nav-badge">
      <span aria-hidden="true">{n > 99 ? '99+' : n}</span>
      <span className="sr-only">{n === 1 ? ', 1 ticket con respuesta nueva' : `, ${n} tickets con respuesta nueva`}</span>
    </span>
  );
}
