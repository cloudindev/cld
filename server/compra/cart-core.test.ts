import { describe, expect, it } from 'vitest';
import { MockBilling } from '../providers/billing/mock';
import type { CartItem } from '../db/schema';
import {
  addDomain,
  addHostingForDomain,
  addProduct,
  buildOrderInput,
  buildQuote,
  canUseCart,
  CartError,
  domainModeOf,
  domainsWithoutHosting,
  lineKey,
  removeLine,
  sanitizeItems,
  setExtra,
  setProductCycle,
  setProductDomain,
  withTax,
  type ProductLine,
} from './cart-core';
import { availableCycles, cyclePrice, pickCycle } from './catalog';

const b = new MockBilling();

describe('carrito', () => {
  it('varios dominios y luego alojamiento para uno de ellos (paso «¿Añades alojamiento?»)', () => {
    let items: CartItem[] = addDomain([], 'register', 'espiga-uno.es');
    items = addDomain(items, 'register', 'espiga-uno.com');
    expect(domainsWithoutHosting(items)).toEqual(['espiga-uno.es', 'espiga-uno.com']);
    items = addHostingForDomain(items, 299, 'annually', 'espiga-uno.es');
    expect(items[2]).toEqual({ kind: 'product', pid: 299, billingCycle: 'annually', domain: 'espiga-uno.es' });
    expect(domainModeOf(items, items[2] as ProductLine)).toBe('register');
    expect(domainsWithoutHosting(items)).toEqual(['espiga-uno.com']);
    // Ni dos alojamientos para el mismo dominio, ni para un dominio que no está, ni un plan que no es alojamiento.
    expect(() => addHostingForDomain(items, 298, 'annually', 'espiga-uno.es')).toThrow(CartError);
    expect(() => addHostingForDomain(items, 298, 'annually', 'otro-demo.es')).toThrow(CartError);
    expect(() => addHostingForDomain(items, 301, 'monthly', 'espiga-uno.com')).toThrow(CartError);
  });


  it('alojamiento + dominio nuevo + complemento, y cambio a dominio propio', () => {
    let items: CartItem[] = addProduct([], 298, 'annually').items;
    const key = lineKey(items[0]!);
    items = setProductDomain(items, 0, key, 'register', 'espiga-nueva.es');
    expect(items).toEqual([
      { kind: 'product', pid: 298, billingCycle: 'annually', domain: 'espiga-nueva.es' },
      { kind: 'domain', action: 'register', domain: 'espiga-nueva.es', years: 1 },
    ]);
    expect(domainModeOf(items, items[0] as ProductLine)).toBe('register');
    items = setExtra(items, 0, lineKey(items[0]!), 16, true);
    expect(items).toHaveLength(3);
    // Cambiar a «ya tengo el dominio» con otro nombre: fuera la línea de registro; el complemento sigue al dominio.
    items = setProductDomain(items, 0, lineKey(items[0]!), 'own', 'mio-demo.com');
    expect(items.filter(i => i.kind === 'domain')).toEqual([]);
    expect(items.find(i => i.kind === 'product' && i.pid === 16)).toMatchObject({ domain: 'mio-demo.com' });
    expect(domainModeOf(items, items[0] as ProductLine)).toBe('own');
    // Quitar el alojamiento quita su complemento.
    expect(removeLine(items, 0, lineKey(items[0]!))).toEqual([]);
  });

  it('un formulario viejo no toca otra línea', () => {
    const items = addProduct([], 298, 'annually').items;
    expect(() => removeLine(items, 0, 'p:299:')).toThrow(CartError);
    expect(() => setProductCycle(items, 3, lineKey(items[0]!), 'monthly')).toThrow(CartError);
  });

  it('solo productos de la web y como mucho 10 líneas', () => {
    expect(() => addProduct([], 999, 'annually')).toThrow(CartError);
    let items: CartItem[] = [];
    for (let i = 0; i < 10; i++) items = addDomain(items, 'register', `dominio-${i}-demo.es`);
    expect(() => addDomain(items, 'register', 'otro-demo.es')).toThrow(CartError);
    // El mismo dominio no se duplica: cambia de acción.
    expect(addDomain(items, 'transfer', 'dominio-0-demo.es')[0]).toMatchObject({ action: 'transfer' });
  });

  it('descarta lo guardado que no cuadra', () => {
    expect(sanitizeItems([{ kind: 'product', pid: 1, billingCycle: 'annually' }])).toHaveLength(1);
    expect(sanitizeItems([{ kind: 'product', pid: '1; drop' }])).toEqual([]);
    expect(sanitizeItems('nada')).toEqual([]);
  });

  it('presupuesto con precios de WHMCS, avisos y total con IVA', async () => {
    const products = await b.listProducts();
    const tlds = await b.listTldPricing();
    let items: CartItem[] = addProduct([], 298, 'annually').items;
    let quote = buildQuote(items, products, tlds);
    expect(quote.issues.map(i => i.message)).toEqual(['Elige el dominio de S.']);
    items = setProductDomain(items, 0, lineKey(items[0]!), 'register', 'espiga-nueva.es');
    items = addDomain(items, 'transfer', 'otro-demo.com');
    quote = buildQuote(items, products, tlds);
    expect(quote.issues).toEqual([]);
    expect(quote.lines.map(l => l.amountCents)).toEqual([9588, 995, 1395]);
    expect(quote.subtotalCents).toBe(11978);
    const taxed = withTax(quote, { country: 'ES', postcode: '33001', taxId: '12345678Z' });
    expect(taxed.totalCents).toBe(11978 + 2515);
    // Producto que ya no está en el catálogo o ciclo no disponible.
    expect(buildQuote([{ kind: 'product', pid: 4, billingCycle: 'annually' }], products, tlds).issues).toHaveLength(1);
    expect(buildQuote([{ kind: 'product', pid: 281, billingCycle: 'annually' }], products, tlds).issues.length).toBeGreaterThan(0);
    expect(buildQuote([], products, tlds).issues[0]!.message).toBe('El carrito está vacío.');
  });

  it('ciclos: el pedido si existe; si no, el anual', async () => {
    const starter = (await b.listProducts({ pids: [1] }))[0]!;
    expect(availableCycles(starter).map(c => c.cycle)).toEqual(['monthly', 'annually']);
    expect(pickCycle(starter, 'monthly')).toBe('monthly');
    expect(pickCycle(starter, 'triennially')).toBe('annually');
    expect(pickCycle(starter, '<script>')).toBe('annually');
  });

  it('el hosting web solo se contrata al año; el VPS, al mes o al año', async () => {
    const [hosting, vps] = await b.listProducts({ pids: [298, 301] });
    expect(availableCycles(hosting!).map(c => c.cycle)).toEqual(['annually']);
    expect(pickCycle(hosting!, 'monthly')).toBe('annually');
    expect(cyclePrice(hosting!, 'monthly')).toBeNull();
    expect(availableCycles(vps!).map(c => c.cycle)).toEqual(['monthly', 'annually']);
  });

  it('pedido de WHMCS: alojamiento con su dominio y transferencia con su EPP', () => {
    let items: CartItem[] = addProduct([], 299, 'annually').items;
    items = setProductDomain(items, 0, lineKey(items[0]!), 'register', 'espiga-nueva.es');
    items = addDomain(items, 'transfer', 'otro-demo.com');
    expect(() => buildOrderInput(items, { clientId: 9001, paymentMethod: 'banktransfer', eppCodes: {} })).toThrow('Falta el código de transferencia de otro-demo.com.');
    const order = buildOrderInput(items, { clientId: 9001, paymentMethod: 'banktransfer', eppCodes: { 'otro-demo.com': ' Ab3$xyz ' }, clientIp: '192.0.2.1' });
    expect(order).toEqual({
      clientId: 9001,
      paymentMethod: 'banktransfer',
      products: [{ pid: 299, billingCycle: 'annually', domain: 'espiga-nueva.es' }],
      domains: [
        { domain: 'espiga-nueva.es', type: 'register', years: 1 },
        { domain: 'otro-demo.com', type: 'transfer', years: 1, eppCode: 'Ab3$xyz' },
      ],
      clientIp: '192.0.2.1',
    });
    expect(() => buildOrderInput([], { clientId: 9001, paymentMethod: 'stripe', eppCodes: {} })).toThrow(CartError);
  });

  it('otra cuenta no puede usar el carrito', () => {
    expect(canUseCart({ accountId: null }, null)).toBe(true);
    expect(canUseCart({ accountId: null }, 'a')).toBe(true);
    expect(canUseCart({ accountId: 'a' }, 'a')).toBe(true);
    expect(canUseCart({ accountId: 'a' }, 'b')).toBe(false);
    expect(canUseCart({ accountId: 'a' }, null)).toBe(false);
  });
});
