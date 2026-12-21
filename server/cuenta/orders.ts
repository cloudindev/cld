import 'server-only';
import { cache } from 'react';
import { audit } from '../audit';
import { NotOwnedError, parseId, pickOwned } from '../guards/ownership-core';
import type { PanelContext } from '../panel/context';
import { billing } from '../providers';
import type { Order } from '../providers/billing/types';

/** Pedidos del cliente (GetOrders), hasta 250, una vez por petición. */
export const ordersOf = cache(async (clientId: number): Promise<Order[]> => {
  const first = await billing().listOrders(clientId, { limit: 250 });
  return first.orders;
});

/**
 * Pedido pendiente: aún sin activar (WHMCS «Pending»). Los activos ya son servicios y los cancelados o con
 * fraude no interesan: el panel solo enseña los pendientes (decisión del cliente, 2026-12-21).
 */
export function isPendingOrder(order: Pick<Order, 'status'>): boolean {
  return order.status.toLowerCase() === 'pending';
}

/**
 * Guarda de propiedad de un pedido (no está en server/guards porque es de esta área): mismo contrato que
 * los guardas comunes — id validado, buscado entre los del cliente de la sesión, intento ajeno auditado y
 * `NotOwnedError` (la página lo convierte en 404 con `orNotFound`).
 */
export async function requireOwnedOrder(ctx: PanelContext, rawId: unknown): Promise<Order> {
  const id = parseId(rawId);
  const order = id === null ? null : pickOwned(await ordersOf(ctx.clientId), id, ctx.clientId, o => o.orderId, o => o.clientId);
  if (order) return order;
  const error = new NotOwnedError('order', id ?? rawId);
  await audit({ accountId: ctx.accountId, whmcsClientId: ctx.clientId, action: 'security.ownership_denied', targetType: 'order', targetId: error.targetId, result: 'denied' });
  throw error;
}
