import type { Classification, Section } from '../panel/classify';
import type { InfraKind } from '../providers/infra/types';

/**
 * Rutas del área «baremetal» ↔ secciones de la clasificación de productos (server/panel/classify.ts).
 * Reglas puras: las usan las páginas, las acciones y las pruebas.
 */

export type ServiceRoute = 'vps' | 'dedicados' | 'licencias' | 'ip' | 'otros';

export interface RouteInfo {
  route: ServiceRoute;
  /** Base de la URL de la lista (con barra final). */
  base: string;
  /** Nombre de la sección en plural (título de la lista). */
  title: string;
  /** Nombre de un elemento (migas, títulos de la ficha). */
  singular: string;
  /** Universo de las migas. */
  universeLabel: string;
  universeHref: string;
  /** Máquina gestionable con InfraProvider. */
  infraKind: InfraKind | null;
}

export const ROUTES: Record<ServiceRoute, RouteInfo> = {
  vps: { route: 'vps', base: '/panel/bare-metal/vps/', title: 'VPS', singular: 'VPS', universeLabel: 'Bare Metal', universeHref: '/panel/bare-metal/vps/', infraKind: 'vps' },
  dedicados: { route: 'dedicados', base: '/panel/bare-metal/dedicados/', title: 'Servidores dedicados', singular: 'Servidor dedicado', universeLabel: 'Bare Metal', universeHref: '/panel/bare-metal/vps/', infraKind: 'dedicated' },
  licencias: { route: 'licencias', base: '/panel/bare-metal/licencias/', title: 'Licencias', singular: 'Licencia', universeLabel: 'Bare Metal', universeHref: '/panel/bare-metal/vps/', infraKind: null },
  ip: { route: 'ip', base: '/panel/bare-metal/ip/', title: 'IP', singular: 'IP adicional', universeLabel: 'Bare Metal', universeHref: '/panel/bare-metal/vps/', infraKind: null },
  otros: { route: 'otros', base: '/panel/otros/', title: 'Servicios y productos', singular: 'Servicio', universeLabel: 'Otros', universeHref: '/panel/otros/', infraKind: null },
};

const BARE_METAL_ROUTE: Partial<Record<Section, ServiceRoute>> = {
  vps: 'vps',
  // Los complementos de Bare Metal facturados como servicio (snapshot, backup, disco…) se ven con los VPS,
  // igual que enlaza el Resumen (server/panel/summary.ts → serviceHref).
  'baremetal-addon': 'vps',
  dedicated: 'dedicados',
  licenses: 'licencias',
  ip: 'ip',
};

/** Ruta del área para una clasificación, o null si no es del área (Web Cloud). */
export function routeOf(c: Classification): ServiceRoute | null {
  if (c.universe === 'otros') return 'otros';
  if (c.universe === 'bare-metal') return BARE_METAL_ROUTE[c.section] ?? 'vps';
  return null;
}

/** ¿Este servicio se ve en esta ruta? (si no, la ficha redirige a la suya). */
export function belongsTo(route: ServiceRoute, c: Classification): boolean {
  return routeOf(c) === route;
}

/** Secciones de la clasificación que lista cada ruta. */
export function sectionsOf(route: ServiceRoute): Section[] | 'all' {
  switch (route) {
    case 'vps':
      return ['vps'];
    case 'dedicados':
      return ['dedicated'];
    case 'licencias':
      return ['licenses'];
    case 'ip':
      return ['ip'];
    case 'otros':
      return 'all';
  }
}

export function detailHref(route: ServiceRoute, serviceId: number, tab?: 'gestion' | 'plan' | 'cancelar' | 'facturas'): string {
  return `${ROUTES[route].base}${serviceId}/${tab ? `${tab}/` : ''}`;
}

/** Href de la ficha de cualquier servicio clasificado (los de Web Cloud van a su área). */
export function anyServiceHref(serviceId: number, c: Classification): string {
  const route = routeOf(c);
  if (route) return detailHref(route, serviceId);
  return c.section === 'email' ? `/panel/web-cloud/correo/${serviceId}/` : `/panel/web-cloud/alojamientos/${serviceId}/`;
}

/** Etiquetas de los grupos de «Otros». */
export const OTHER_SECTION_LABEL: Partial<Record<Section, string>> = {
  agency: 'Servicios de agencia',
  ssl: 'Certificados SSL',
  'software-license': 'Licencias de software',
  'domain-service': 'Servicios de dominio',
};

/** Orden de los grupos en «Otros». */
export const OTHER_SECTION_ORDER: Section[] = ['agency', 'software-license', 'ssl', 'domain-service'];
