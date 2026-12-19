/**
 * Navegación del panel, estilo consola de OVH: cinco universos arriba y el menú del universo a la
 * izquierda. Solo datos y las reglas ruta → universo / ítem activo, para que la barra superior y el
 * menú lateral nunca discrepen (copiado de OLA src/components/app/shell/nav-model.ts y adaptado).
 *
 * Para añadir una sección: un ítem aquí y su carpeta en app/panel (ver docs/panel/areas.md).
 */

export type UniverseKey = 'inicio' | 'bare-metal' | 'web-cloud' | 'dominios' | 'otros';

export type NavIcon =
  | 'home' | 'receipt' | 'cart' | 'wallet' | 'card' | 'user' | 'lifebuoy'
  | 'server' | 'server-cog' | 'key' | 'network' | 'hard-drive' | 'mail' | 'globe' | 'globe-plus' | 'arrow-right-left' | 'briefcase';

export interface NavItem {
  href: string;
  label: string;
  icon: NavIcon;
  /** Coincidencia exacta (para el «Resumen» de /panel/). */
  exact?: boolean;
  /** Otros prefijos que también lo marcan como activo. */
  alsoActiveOn?: readonly string[];
}

export interface Universe {
  key: UniverseKey;
  label: string;
  href: string;
  /** Prefijos de ruta que pertenecen a este universo. */
  prefixes: readonly string[];
  items: readonly NavItem[];
}

export const UNIVERSES: readonly Universe[] = [
  {
    key: 'inicio',
    label: 'Inicio',
    href: '/panel/',
    prefixes: ['/panel/facturas/', '/panel/pedidos/', '/panel/saldo/', '/panel/formas-de-pago/', '/panel/cuenta/', '/panel/soporte/', '/panel/confirmar/'],
    items: [
      { href: '/panel/', label: 'Resumen', icon: 'home', exact: true },
      { href: '/panel/facturas/', label: 'Facturas', icon: 'receipt' },
      { href: '/panel/pedidos/', label: 'Pedidos', icon: 'cart' },
      { href: '/panel/saldo/', label: 'Saldo', icon: 'wallet' },
      { href: '/panel/formas-de-pago/', label: 'Formas de pago', icon: 'card' },
      { href: '/panel/cuenta/', label: 'Mi cuenta', icon: 'user', alsoActiveOn: ['/panel/confirmar/'] },
      { href: '/panel/soporte/', label: 'Soporte', icon: 'lifebuoy' },
    ],
  },
  {
    key: 'bare-metal',
    label: 'Bare Metal',
    href: '/panel/bare-metal/vps/',
    prefixes: ['/panel/bare-metal/'],
    items: [
      { href: '/panel/bare-metal/vps/', label: 'VPS', icon: 'server' },
      { href: '/panel/bare-metal/dedicados/', label: 'Servidores dedicados', icon: 'server-cog' },
      { href: '/panel/bare-metal/licencias/', label: 'Licencias', icon: 'key' },
      { href: '/panel/bare-metal/ip/', label: 'IP', icon: 'network' },
    ],
  },
  {
    key: 'web-cloud',
    label: 'Web Cloud',
    href: '/panel/web-cloud/alojamientos/',
    prefixes: ['/panel/web-cloud/'],
    items: [
      { href: '/panel/web-cloud/alojamientos/', label: 'Alojamientos', icon: 'hard-drive' },
      { href: '/panel/web-cloud/correo/', label: 'Correo', icon: 'mail' },
    ],
  },
  {
    key: 'dominios',
    label: 'Dominios',
    href: '/panel/dominios/',
    prefixes: ['/panel/dominios/'],
    items: [
      { href: '/panel/dominios/', label: 'Mis dominios', icon: 'globe', exact: false, alsoActiveOn: [] },
      { href: '/panel/dominios/registrar/', label: 'Registrar', icon: 'globe-plus' },
      { href: '/panel/dominios/transferir/', label: 'Transferir', icon: 'arrow-right-left' },
    ],
  },
  {
    key: 'otros',
    label: 'Otros',
    href: '/panel/otros/',
    prefixes: ['/panel/otros/'],
    items: [{ href: '/panel/otros/', label: 'Servicios y productos', icon: 'briefcase' }],
  },
];

function withSlash(path: string): string {
  return path.endsWith('/') ? path : `${path}/`;
}

/** Universo de una ruta. Lo desconocido bajo /panel es «Inicio». */
export function universeOf(pathname: string): UniverseKey {
  const p = withSlash(pathname);
  for (const u of UNIVERSES) if (u.key !== 'inicio' && u.prefixes.some(prefix => p.startsWith(prefix))) return u.key;
  return 'inicio';
}

/** ¿Está activo el ítem? Los ítems «raíz» de un universo no se marcan en las subpáginas de sus hermanos. */
export function isItemActive(item: NavItem, pathname: string, siblings: readonly NavItem[] = []): boolean {
  const p = withSlash(pathname);
  if (item.exact) return p === item.href;
  if ((item.alsoActiveOn ?? []).some(prefix => p.startsWith(prefix))) return true;
  if (!p.startsWith(item.href)) return false;
  // Si un hermano más específico también coincide (p. ej. /panel/dominios/registrar/), gana el hermano.
  return !siblings.some(s => s !== item && s.href.length > item.href.length && s.href.startsWith(item.href) && p.startsWith(s.href));
}

/** Todas las rutas del menú (las usa la prueba de humo). */
export function allNavHrefs(): string[] {
  return UNIVERSES.flatMap(u => u.items.map(i => i.href));
}
