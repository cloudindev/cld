import { describe, expect, it } from 'vitest';
import { domainSearchForm, newCheckoutEnabled, orderHref, pidFromWhmcsOrderUrl, whmcsDomainCart, whmcsProductCart } from './orderLinks';

describe('enlaces de «Contratar»', () => {
  it('la compra nueva solo con el WHMCS simulado o con escrituras reales activadas', () => {
    expect(newCheckoutEnabled({})).toBe(false);
    expect(newCheckoutEnabled({ WHMCS_WRITE_ENABLED: 'false' })).toBe(false);
    expect(newCheckoutEnabled({ WHMCS_WRITE_ENABLED: 'true' })).toBe(true);
    expect(newCheckoutEnabled({ USE_MOCK_PROVIDERS: 'true' })).toBe(true);
    expect(newCheckoutEnabled({ USE_MOCK_PROVIDERS: 'true', MOCK_WRITES_DISABLED: 'true' })).toBe(false);
    expect(newCheckoutEnabled({ USE_MOCK_PROVIDERS: 'true', MOCK_WHMCS: 'false' })).toBe(false);
    expect(newCheckoutEnabled({ MOCK_WHMCS: 'true' })).toBe(true);
  });

  it('reconoce los enlaces de pedido de WHMCS', () => {
    expect(pidFromWhmcsOrderUrl('https://panel.cloudin.pro/cart.php?a=add&pid=2&billingcycle=monthly')).toEqual({ pid: 2, cycle: 'monthly' });
    expect(pidFromWhmcsOrderUrl('https://panel.cloudin.pro/store/hosting-web/premiun')).toEqual({ pid: 2 });
    expect(pidFromWhmcsOrderUrl('https://panel.cloudin.pro/store/otra/cosa')).toBeNull();
    expect(pidFromWhmcsOrderUrl('https://evil.example/cart.php?a=add&pid=2')).toBeNull();
    expect(pidFromWhmcsOrderUrl('https://panel.cloudin.pro/submitticket.php')).toBeNull();
  });

  it('con la compra apagada no cambia nada (respaldo: carrito de WHMCS)', () => {
    const href = whmcsProductCart(1);
    expect(orderHref(href, false)).toBe(href);
    expect(orderHref(href, true)).toBe('/comprar/?pid=1');
    expect(orderHref('https://panel.cloudin.pro/store/hosting-web/starter', true)).toBe('/comprar/?pid=1');
    expect(orderHref('/contacto/', true)).toBe('/contacto/');
    const form = { action: whmcsDomainCart(), method: 'post', target: '_blank', className: 'n22' };
    expect(domainSearchForm(form, false)).toBe(form);
    expect(domainSearchForm(form, true)).toEqual({ action: '/comprar/buscar/', method: 'post', className: 'n22' });
    expect(domainSearchForm({ action: '/contacto/', target: '_self' }, true)).toEqual({ action: '/contacto/', target: '_self' });
  });
});
