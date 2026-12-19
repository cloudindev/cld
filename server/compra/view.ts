import 'server-only';
import { cache } from 'react';
import { buildQuote, type Quote } from './cart-core';
import { loadCart } from './cart';
import { loadCatalog, loadTldPricing } from './data';

/** Datos comunes de las pantallas de la compra: carrito de la petición + presupuesto con precios de WHMCS. */
export const loadCartView = cache(async () => {
  const { cart, ctx } = await loadCart();
  if (!cart || cart.items.length === 0) return { cart, ctx, quote: null as Quote | null, catalog: await loadCatalog() };
  const [catalog, tlds] = await Promise.all([loadCatalog(), cart.items.some(it => it.kind === 'domain') ? loadTldPricing() : Promise.resolve([])]);
  return { cart, ctx, quote: buildQuote(cart.items, catalog, tlds), catalog };
});
