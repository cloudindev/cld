import type { Service } from '../providers/billing/types';
import type { InfraCapability, InfraServer } from '../providers/infra/types';
import type { ServiceRoute } from './sections';

/**
 * Reglas puras del área «baremetal»: cancelación, operaciones de infraestructura y gestiones que, al no
 * tener API, se piden por ticket.
 */

// ─── cancelación (WHMCS AddCancelRequest) ───────────────────────────────────

export interface PendingCancellation {
  requestedAt: string;
  type: 'Immediate' | 'End of Billing Period';
}

export type CancellationEligibility = { ok: true } | { ok: false; reason: string };

const CANCELLABLE = new Set(['Active', 'Suspended']);

export function cancellationEligibility(service: Pick<Service, 'status'>, pending: PendingCancellation | null): CancellationEligibility {
  if (pending) return { ok: false, reason: 'Ya nos has pedido la cancelación de este servicio. La estamos tramitando.' };
  if (service.status === 'Pending') return { ok: false, reason: 'El servicio aún está pendiente de activar. Si ya no lo quieres, abre un ticket y anulamos el pedido.' };
  if (!CANCELLABLE.has(service.status)) return { ok: false, reason: 'Este servicio ya no está activo, así que no hace falta cancelarlo.' };
  return { ok: true };
}

export const CANCELLATION_TYPE_LABEL: Record<PendingCancellation['type'], string> = {
  'End of Billing Period': 'Al final del periodo pagado',
  Immediate: 'Inmediata',
};

// ─── operaciones de infraestructura ─────────────────────────────────────────

export type InfraOp = 'start' | 'stop' | 'reboot' | 'console' | 'reinstall' | 'snapshot.create' | 'snapshot.restore' | 'snapshot.delete';

export interface InfraOpInfo {
  label: string;
  capability: InfraCapability;
  /** Pide confirmar la identidad (contraseña o 2FA) en los últimos 10 minutos. */
  reauth: boolean;
  /** Pide marcar una casilla de confirmación. */
  confirm: string | null;
  /** Nombre de la acción en el registro de auditoría. */
  auditAction: string;
}

export const INFRA_OPS: Record<InfraOp, InfraOpInfo> = {
  start: { label: 'Encender', capability: 'power', reauth: false, confirm: null, auditAction: 'baremetal.power.start' },
  reboot: { label: 'Reiniciar', capability: 'power', reauth: false, confirm: 'Entiendo que el servidor se reiniciará y estará unos minutos sin servicio.', auditAction: 'baremetal.power.reboot' },
  stop: { label: 'Apagar', capability: 'power', reauth: true, confirm: 'Entiendo que el servidor se apagará y no dará servicio hasta que lo vuelva a encender.', auditAction: 'baremetal.power.stop' },
  console: { label: 'Abrir consola', capability: 'console', reauth: true, confirm: null, auditAction: 'baremetal.console.open' },
  reinstall: { label: 'Reinstalar', capability: 'reinstall', reauth: true, confirm: 'Entiendo que se BORRARÁN todos los datos del disco y no se pueden recuperar.', auditAction: 'baremetal.reinstall' },
  'snapshot.create': { label: 'Crear snapshot', capability: 'snapshots', reauth: false, confirm: null, auditAction: 'baremetal.snapshot.create' },
  'snapshot.restore': { label: 'Restaurar', capability: 'snapshots', reauth: true, confirm: 'Entiendo que se perderá todo lo que haya cambiado desde que se hizo el snapshot.', auditAction: 'baremetal.snapshot.restore' },
  'snapshot.delete': { label: 'Borrar', capability: 'snapshots', reauth: true, confirm: 'Entiendo que el snapshot se borrará para siempre.', auditAction: 'baremetal.snapshot.delete' },
};

export type InfraOpCheck = { ok: true } | { ok: false; reason: string };

/** ¿Se puede hacer esta operación ahora? (estado en WHMCS, capacidades y estado de la máquina). */
export function infraOpAllowed(op: InfraOp, serviceStatus: string, server: Pick<InfraServer, 'powerState' | 'capabilities' | 'maxSnapshots'> | null, snapshotCount = 0): InfraOpCheck {
  if (!server) return { ok: false, reason: 'Este servidor todavía no se puede gestionar desde el panel. Abre un ticket y lo hacemos nosotros.' };
  if (serviceStatus !== 'Active') return { ok: false, reason: serviceStatus === 'Suspended' ? 'El servicio está suspendido. Cuando se reactive podrás gestionarlo desde aquí.' : 'El servicio no está activo.' };
  const info = INFRA_OPS[op];
  if (!server.capabilities.includes(info.capability)) return { ok: false, reason: 'Esta opción no está disponible para este servidor.' };
  const busy = server.powerState === 'installing' || server.powerState === 'restoring' || server.powerState === 'rebooting';
  if (busy && op !== 'console') return { ok: false, reason: 'Hay una tarea en curso. Espera a que termine.' };
  if (op === 'start' && server.powerState === 'running') return { ok: false, reason: 'El servidor ya está encendido.' };
  if ((op === 'stop' || op === 'reboot') && server.powerState !== 'running') return { ok: false, reason: 'El servidor no está encendido.' };
  if (op === 'snapshot.create' && snapshotCount >= server.maxSnapshots) return { ok: false, reason: `Has llegado al máximo de ${server.maxSnapshots} snapshots. Borra uno para crear otro.` };
  return { ok: true };
}

export const POWER_STATE_LABEL: Record<InfraServer['powerState'], { label: string; tone: 'success' | 'warning' | 'danger' | 'info' | 'neutral' }> = {
  running: { label: 'Encendido', tone: 'success' },
  stopped: { label: 'Apagado', tone: 'neutral' },
  rebooting: { label: 'Reiniciando', tone: 'info' },
  installing: { label: 'Instalando', tone: 'info' },
  restoring: { label: 'Restaurando', tone: 'info' },
  unknown: { label: 'Desconocido', tone: 'neutral' },
};

// ─── gestiones por ticket (sin API) ─────────────────────────────────────────

export interface ManualTask {
  title: string;
  description: string;
  /** Asunto del ticket (ya con el nombre del servicio). */
  subject: string;
  department: 'tecnico' | 'facturacion' | 'comercial';
}

/**
 * Lo que el cliente puede pedir sobre un servicio y que hoy no tiene API. Cada una se convierte en un
 * «Abrir ticket» con el servicio y el asunto ya puestos (nunca un botón falso).
 * `withInfra`: lo que ya hace el proveedor de infraestructura no se repite aquí.
 */
export function manualTasks(route: ServiceRoute, name: string, withInfra: InfraCapability[] = []): ManualTask[] {
  const t = (title: string, description: string, subject: string, department: ManualTask['department'] = 'tecnico'): ManualTask => ({ title, description, subject: `${subject} · ${name}`.slice(0, 120), department });
  switch (route) {
    case 'vps':
    case 'dedicados': {
      const list: ManualTask[] = [];
      if (!withInfra.includes('power')) list.push(t('Reiniciar, apagar o encender', 'Lo hacemos al momento en horario de soporte y te avisamos cuando esté de nuevo en marcha.', 'Reiniciar el servidor'));
      if (!withInfra.includes('console')) list.push(t('Acceso por consola', 'Si no puedes entrar por SSH o escritorio remoto, te damos acceso temporal a la consola o lo revisamos nosotros.', 'Acceso a la consola'));
      if (!withInfra.includes('reinstall')) list.push(t('Reinstalar el sistema', 'Indica el sistema operativo que quieres. Se borran todos los datos del disco.', 'Reinstalar el sistema operativo'));
      if (!withInfra.includes('snapshots')) list.push(t('Snapshots y copias', 'Hacemos un snapshot antes de un cambio delicado o restauramos uno existente.', 'Snapshot o copia de seguridad'));
      list.push(
        t('DNS inverso (rDNS)', 'Cambiamos el nombre inverso de tus IP, por ejemplo para el correo saliente.', 'Cambiar el DNS inverso'),
        t('Ampliar recursos', 'Más CPU, memoria o disco sin cambiar de servidor. Te pasamos el presupuesto.', 'Ampliar recursos', 'comercial'),
        t('Cortafuegos y red', 'Abrir o cerrar puertos, IP adicionales o redes privadas.', 'Cortafuegos y red'),
      );
      return list;
    }
    case 'licencias':
      return [
        t('Cambiar la IP de la licencia', 'Movemos la licencia a otro servidor o IP.', 'Cambiar la IP de la licencia'),
        t('Cambiar de edición', 'Pasar a otra edición de la licencia (por ejemplo, más dominios).', 'Cambiar la edición de la licencia', 'comercial'),
        t('Problemas de activación', 'Si el panel dice que la licencia no es válida, la reemitimos.', 'La licencia no se activa'),
      ];
    case 'ip':
      return [
        t('DNS inverso (rDNS)', 'Configuramos el nombre inverso de la IP.', 'Cambiar el DNS inverso de la IP'),
        t('Mover la IP a otro servidor', 'Asignamos la IP a otro de tus servidores.', 'Mover la IP a otro servidor'),
      ];
    case 'otros':
      return [
        t('Consulta sobre el servicio', 'Dudas, cambios en el alcance o el estado del trabajo.', 'Consulta sobre el servicio', 'comercial'),
        t('Informes y resultados', 'Te enviamos el último informe o los resultados del periodo.', 'Informe del servicio', 'comercial'),
        t('Facturación del servicio', 'Cambiar la forma de pago o el ciclo de facturación.', 'Facturación del servicio', 'facturacion'),
      ];
  }
}
