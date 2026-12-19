/**
 * Estados de WHMCS → etiqueta en español y tono del badge. Un solo sitio para que todas las áreas
 * pinten igual un «Active», un «Unpaid» o un «Customer-Reply».
 */
export type Tone = 'success' | 'warning' | 'danger' | 'info' | 'neutral';

const MAP: Record<string, { label: string; tone: Tone }> = {
  // servicios
  active: { label: 'Activo', tone: 'success' },
  pending: { label: 'Pendiente', tone: 'warning' },
  suspended: { label: 'Suspendido', tone: 'danger' },
  terminated: { label: 'Dado de baja', tone: 'neutral' },
  cancelled: { label: 'Cancelado', tone: 'neutral' },
  fraud: { label: 'Bloqueado', tone: 'danger' },
  completed: { label: 'Completado', tone: 'success' },
  // dominios
  'pending transfer': { label: 'Transfiriendo', tone: 'warning' },
  'pending registration': { label: 'Registrando', tone: 'warning' },
  expired: { label: 'Caducado', tone: 'danger' },
  grace: { label: 'Periodo de gracia', tone: 'warning' },
  redemption: { label: 'En redención', tone: 'danger' },
  'transferred away': { label: 'Transferido fuera', tone: 'neutral' },
  // facturas
  paid: { label: 'Pagada', tone: 'success' },
  unpaid: { label: 'Pendiente de pago', tone: 'warning' },
  overdue: { label: 'Vencida', tone: 'danger' },
  draft: { label: 'Borrador', tone: 'neutral' },
  refunded: { label: 'Reembolsada', tone: 'info' },
  collections: { label: 'En reclamación', tone: 'danger' },
  'payment pending': { label: 'Pago en curso', tone: 'info' },
  // tickets
  open: { label: 'Abierto', tone: 'info' },
  answered: { label: 'Respondido', tone: 'success' },
  'customer-reply': { label: 'Esperando respuesta', tone: 'warning' },
  'on hold': { label: 'En espera', tone: 'neutral' },
  'in progress': { label: 'En curso', tone: 'info' },
  closed: { label: 'Cerrado', tone: 'neutral' },
};

export function statusInfo(status: string | null | undefined): { label: string; tone: Tone } {
  const key = (status ?? '').trim().toLowerCase();
  return MAP[key] ?? { label: status && status.trim() !== '' ? status : 'Desconocido', tone: 'neutral' };
}

/** Una factura pendiente cuya fecha de vencimiento ya pasó se muestra como «Vencida». */
export function invoiceDisplayStatus(status: string, dueDate: string | null, today = new Date().toISOString().slice(0, 10)): string {
  return status.toLowerCase() === 'unpaid' && dueDate !== null && dueDate < today ? 'Overdue' : status;
}
