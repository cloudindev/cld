import 'server-only';
import { and, desc, eq, gt, isNull, or } from 'drizzle-orm';
import { checkoutSessions, db, type CartItem } from '../db';
import { sanitizeItems } from './cart-core';
import type { CartRow, CheckoutStore } from './order-core';

/**
 * Carritos en Postgres (tabla `checkout_sessions`). La cookie lleva un token aleatorio y aquí solo se guarda
 * su sha256. Un carrito dura 30 días desde el último cambio (se puede retomar).
 */

export const CART_TTL_MS = 30 * 86_400_000;

type Row = typeof checkoutSessions.$inferSelect;

function toCart(row: Row): CartRow {
  return {
    id: row.id,
    accountId: row.accountId,
    status: row.status,
    items: sanitizeItems(row.items),
    paymentMethod: row.paymentMethod,
    whmcsOrderId: row.whmcsOrderId,
    whmcsInvoiceId: row.whmcsInvoiceId,
    quote: row.quote ?? null,
  };
}

const live = () => gt(checkoutSessions.expiresAt, new Date());
const expiry = () => new Date(Date.now() + CART_TTL_MS);

export async function findCartByTokenHash(tokenHash: string): Promise<CartRow | null> {
  const rows = await db().select().from(checkoutSessions).where(and(eq(checkoutSessions.tokenHash, tokenHash), live())).limit(1);
  return rows[0] ? toCart(rows[0]) : null;
}

/** El último carrito abierto de una cuenta (para retomarlo en otro navegador). */
export async function findOpenCartForAccount(accountId: string): Promise<CartRow | null> {
  const rows = await db()
    .select()
    .from(checkoutSessions)
    .where(and(eq(checkoutSessions.accountId, accountId), eq(checkoutSessions.status, 'open'), live()))
    .orderBy(desc(checkoutSessions.updatedAt))
    .limit(1);
  return rows[0] ? toCart(rows[0]) : null;
}

export async function createCart(tokenHash: string, accountId: string | null): Promise<CartRow> {
  const rows = await db().insert(checkoutSessions).values({ tokenHash, accountId, expiresAt: expiry() }).returning();
  return toCart(rows[0]!);
}

/** Cambia el token de un carrito (al retomarlo desde la cuenta en un navegador nuevo). */
export async function rotateToken(cartId: string, tokenHash: string): Promise<void> {
  await db().update(checkoutSessions).set({ tokenHash, updatedAt: new Date(), expiresAt: expiry() }).where(eq(checkoutSessions.id, cartId));
}

/** Guarda las líneas (solo si el carrito sigue abierto). */
export async function saveItems(cartId: string, items: CartItem[], step: string): Promise<boolean> {
  const rows = await db()
    .update(checkoutSessions)
    .set({ items, step, updatedAt: new Date(), expiresAt: expiry() })
    .where(and(eq(checkoutSessions.id, cartId), eq(checkoutSessions.status, 'open')))
    .returning({ id: checkoutSessions.id });
  return rows.length > 0;
}

/** Asigna el carrito a la cuenta que ha entrado (solo si no tenía cuenta o ya era suya). */
export async function attachAccount(cartId: string, accountId: string): Promise<boolean> {
  const rows = await db()
    .update(checkoutSessions)
    .set({ accountId, updatedAt: new Date() })
    .where(and(eq(checkoutSessions.id, cartId), or(isNull(checkoutSessions.accountId), eq(checkoutSessions.accountId, accountId))))
    .returning({ id: checkoutSessions.id });
  return rows.length > 0;
}

export const dbCheckoutStore: CheckoutStore = {
  async claimForOrder(cartId, accountId) {
    const rows = await db()
      .update(checkoutSessions)
      .set({ status: 'submitted', accountId, step: 'revision', updatedAt: new Date() })
      .where(
        and(
          eq(checkoutSessions.id, cartId),
          eq(checkoutSessions.status, 'open'),
          or(isNull(checkoutSessions.accountId), eq(checkoutSessions.accountId, accountId)),
        ),
      )
      .returning();
    return rows[0] ? toCart(rows[0]) : null;
  },
  async release(cartId) {
    await db().update(checkoutSessions).set({ status: 'open', updatedAt: new Date() }).where(and(eq(checkoutSessions.id, cartId), eq(checkoutSessions.status, 'submitted')));
  },
  async markOrdered(cartId, data) {
    await db()
      .update(checkoutSessions)
      .set({ whmcsOrderId: data.orderId, whmcsInvoiceId: data.invoiceId, paymentMethod: data.paymentMethod, quote: data.quote, step: 'confirmacion', updatedAt: new Date() })
      .where(eq(checkoutSessions.id, cartId));
  },
  async markFailed(cartId) {
    await db().update(checkoutSessions).set({ status: 'failed', updatedAt: new Date() }).where(eq(checkoutSessions.id, cartId));
  },
  async markPaid(cartId) {
    await db().update(checkoutSessions).set({ status: 'paid', updatedAt: new Date() }).where(eq(checkoutSessions.id, cartId));
  },
};
