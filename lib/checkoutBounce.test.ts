import { describe, expect, it } from 'vitest';
import { bouncePath, safeInternalPath } from './checkoutBounce';

describe('rebote de la compra', () => {
  it('acepta rutas internas', () => {
    expect(safeInternalPath('/comprar/dominio/?tipo=transferir')).toBe('/comprar/dominio/?tipo=transferir');
    expect(safeInternalPath('/iniciar-sesion/verificar/')).toBe('/iniciar-sesion/verificar/');
  });
  it('rechaza destinos externos o raros', () => {
    for (const bad of ['https://evil.example/', '//evil.example/', '/\\evil.example', 'javascript:alert(1)', '', null, '/a b', 'comprar/']) {
      expect(safeInternalPath(bad)).toBeNull();
    }
  });
  it('monta la ruta de rebote con el destino codificado', () => {
    expect(bouncePath('/comprar/dominio/?tipo=transferir')).toBe('/comprar/ir/?a=%2Fcomprar%2Fdominio%2F%3Ftipo%3Dtransferir');
  });
});
