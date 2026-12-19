import { z } from 'zod';

/**
 * Reglas puras de propiedad (sin E/S), probadas en ownership.test.ts. Los guardas de ./ownership.ts las
 * usan con los datos de WHMCS del cliente de la sesión.
 */

/** Id numérico de WHMCS válido: entero positivo razonable. Lo que no lo sea es «no encontrado». */
export const whmcsIdSchema = z.coerce.number().int().positive().max(2_147_483_647);

export function parseId(raw: unknown): number | null {
  const r = whmcsIdSchema.safeParse(raw);
  return r.success ? r.data : null;
}

export class NotOwnedError extends Error {
  readonly targetType: string;
  readonly targetId: string;
  constructor(targetType: string, targetId: unknown) {
    super('recurso no encontrado o ajeno');
    this.name = 'NotOwnedError';
    this.targetType = targetType;
    this.targetId = String(targetId).slice(0, 40);
  }
}

/** Devuelve el elemento de `list` con ese id y del cliente, o null. Comprueba AMBAS cosas. */
export function pickOwned<T>(list: readonly T[], id: number, clientId: number, idOf: (item: T) => number, clientOf: (item: T) => number): T | null {
  const item = list.find(x => idOf(x) === id);
  if (!item) return null;
  return clientOf(item) === clientId ? item : null;
}

/**
 * ¿Puede el panel llamar al registrador o al DNS por este dominio? Solo si el dominio es de verdad del
 * cliente: activo (o en el periodo de gracia/redención que WHMCS marca así). Un dominio «Pending»,
 * «Pending Transfer», «Cancelled», «Transferred Away», «Fraud» o «Expired» es una fila de WHMCS que
 * cualquiera puede tener (basta con un pedido sin pagar de un dominio ajeno, o un dominio caducado que
 * ya ha registrado otro): con ella, el registrador o la zona de Plesk serían los del dueño real.
 * Revisión de seguridad 2026-12-19. La renovación (solo WHMCS) tiene su propia regla.
 */
const MANAGEABLE_DOMAIN_STATUSES = new Set(['active', 'grace', 'redemption']);

export function isManageableDomainStatus(status: string | null | undefined): boolean {
  return MANAGEABLE_DOMAIN_STATUSES.has((status ?? '').trim().toLowerCase());
}

/** Un recurso suelto (factura, ticket) es del cliente solo si su `clientId` coincide. */
export function isOwnedBy(item: { clientId: number } | null | undefined, clientId: number): boolean {
  return !!item && item.clientId === clientId;
}
