import { openTicketHref } from '@/components/panel/ui';

/**
 * Enlace a «Abrir un ticket» con el servicio, el dominio, el asunto o el departamento ya elegidos. Es lo
 * que usan las demás áreas para todo lo que no tiene API (ficheros, SSH, cron, phpMyAdmin, registrador
 * desconocido, gestión de VPS sin proveedor…). Delega en `openTicketHref` del kit, que genera
 * `/panel/soporte/nuevo/?servicio=…&dominio=…&asunto=…&departamento=…`; la página valida el servicio y el
 * dominio con el guarda de propiedad antes de preseleccionarlos.
 *
 *   ticketLink({ serviceId: 5101, subject: 'Acceso SSH' })
 *   → /panel/soporte/nuevo/?servicio=5101&asunto=Acceso+SSH
 */
export function ticketLink(opts: { serviceId?: number; domainId?: number; subject?: string; department?: 'tecnico' | 'facturacion' | 'comercial' } = {}): string {
  return openTicketHref(opts);
}
