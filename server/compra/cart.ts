import 'server-only';
import { cookies } from 'next/headers';
import { cache } from 'react';
import { randomToken, sha256 } from '../crypto';
import { env } from '../env';
import { panelContext, type PanelContext } from '../panel/context';
import { canUseCart } from './cart-core';
import type { CartRow } from './order-core';
import { attachAccount, createCart, findCartByTokenHash, findOpenCartForAccount, rotateToken, CART_TTL_MS } from './store';

/**
 * Carrito de la petición actual: la cookie `cld_cart` (token opaco, httpOnly) y, si hay sesión, la cuenta.
 *  - Con cookie: ese carrito, si no ha caducado y es de nadie o de la cuenta de la sesión.
 *  - Sin cookie (u otro dueño) y con sesión: el último carrito abierto de la cuenta (se retoma).
 * Un carrito de otra cuenta NUNCA se devuelve: es como si no existiera.
 */

export const CART_COOKIE = 'cld_cart';

function cookieOptions() {
  return { httpOnly: true, secure: env().NODE_ENV === 'production', sameSite: 'lax' as const, path: '/', expires: new Date(Date.now() + CART_TTL_MS) };
}

export interface CartLookup {
  cart: CartRow | null;
  ctx: PanelContext | null;
}

/** Para páginas (no escribe cookies). `includeClosed` devuelve también el carrito ya pedido (confirmación y pago). */
export const loadCart = cache(async (includeClosed = false): Promise<CartLookup> => {
  const ctx = await panelContext();
  const accountId = ctx?.accountId ?? null;
  const token = (await cookies()).get(CART_COOKIE)?.value;
  if (token && token.length <= 100) {
    const cart = await findCartByTokenHash(sha256(token)).catch(() => null);
    if (cart && canUseCart(cart, accountId) && (includeClosed || cart.status === 'open')) return { cart, ctx };
  }
  if (accountId) {
    const resumed = await findOpenCartForAccount(accountId).catch(() => null);
    if (resumed) return { cart: resumed, ctx };
  }
  return { cart: null, ctx };
});

/** Para Server Actions y Route Handlers: el carrito abierto de esta persona, creándolo si hace falta. */
export async function ensureOpenCart(): Promise<CartLookup & { cart: CartRow }> {
  const ctx = await panelContext();
  const accountId = ctx?.accountId ?? null;
  const jar = await cookies();
  const token = jar.get(CART_COOKIE)?.value;
  if (token && token.length <= 100) {
    const cart = await findCartByTokenHash(sha256(token));
    if (cart && cart.status === 'open' && canUseCart(cart, accountId)) {
      if (accountId && cart.accountId === null) await attachAccount(cart.id, accountId);
      jar.set(CART_COOKIE, token, cookieOptions());
      return { cart: { ...cart, accountId: cart.accountId ?? accountId }, ctx };
    }
  }
  const fresh = randomToken();
  if (accountId) {
    const resumed = await findOpenCartForAccount(accountId);
    if (resumed) {
      await rotateToken(resumed.id, sha256(fresh));
      jar.set(CART_COOKIE, fresh, cookieOptions());
      return { cart: resumed, ctx };
    }
  }
  const cart = await createCart(sha256(fresh), accountId);
  jar.set(CART_COOKIE, fresh, cookieOptions());
  return { cart, ctx };
}
