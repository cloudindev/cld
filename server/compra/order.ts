import 'server-only';
import { audit } from '../audit';
import { log } from '../log';
import type { PanelContext } from '../panel/context';
import { billing, payments } from '../providers';
import type { Buyer, OrderDeps, PaymentDeps } from './order-core';
import { dbCheckoutStore } from './store';

/** Cableado real de ./order-core.ts: WHMCS y pagos del registro, carrito en Postgres y auditoría. */

/** Registrador de los dominios nuevos (decisión del propietario, 2026-12-19). */
export const NEW_DOMAIN_REGISTRAR = 'dondominio';

export function orderDeps(): OrderDeps {
  return { billing: billing(), store: dbCheckoutStore, audit, newDomainRegistrar: NEW_DOMAIN_REGISTRAR, warn: (event, fields) => log.warn(event, fields) };
}

export function paymentDeps(): PaymentDeps {
  return { billing: billing(), payments: payments(), store: dbCheckoutStore, audit };
}

export function buyerOf(ctx: PanelContext, ip: string | null): Buyer {
  return { accountId: ctx.accountId, clientId: ctx.clientId, email: ctx.email, ip };
}
