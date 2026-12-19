import { describe, expect, it } from 'vitest';
import { allNavHrefs, isItemActive, UNIVERSES, universeOf } from './nav-model';

describe('nav-model', () => {
  it('tiene los cinco universos en orden', () => {
    expect(UNIVERSES.map(u => u.label)).toEqual(['Inicio', 'Bare Metal', 'Web Cloud', 'Dominios', 'Otros']);
  });
  it('ruta → universo', () => {
    expect(universeOf('/panel/')).toBe('inicio');
    expect(universeOf('/panel/facturas/123/')).toBe('inicio');
    expect(universeOf('/panel/soporte/nuevo/')).toBe('inicio');
    expect(universeOf('/panel/bare-metal/vps/5201/')).toBe('bare-metal');
    expect(universeOf('/panel/web-cloud/alojamientos/5101/correo/')).toBe('web-cloud');
    expect(universeOf('/panel/dominios/ejemplo.es/dns/')).toBe('dominios');
    expect(universeOf('/panel/otros')).toBe('otros');
  });
  it('ítem activo', () => {
    const dominios = UNIVERSES.find(u => u.key === 'dominios')!.items;
    const [mis, registrar] = dominios;
    expect(isItemActive(mis!, '/panel/dominios/ejemplo.es/', dominios)).toBe(true);
    expect(isItemActive(mis!, '/panel/dominios/registrar/', dominios)).toBe(false);
    expect(isItemActive(registrar!, '/panel/dominios/registrar/', dominios)).toBe(true);
    const inicio = UNIVERSES[0]!.items;
    expect(isItemActive(inicio[0]!, '/panel/', inicio)).toBe(true);
    expect(isItemActive(inicio[0]!, '/panel/facturas/', inicio)).toBe(false);
  });
  it('todas las rutas del menú son únicas y terminan en /', () => {
    const hrefs = allNavHrefs();
    expect(new Set(hrefs).size).toBe(hrefs.length);
    for (const h of hrefs) expect(h.endsWith('/')).toBe(true);
  });
});
