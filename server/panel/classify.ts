/**
 * Clasificación de los productos de WHMCS en los universos del panel.
 *
 * WHMCS de Cloudin (comprobado el 2026-12-19, solo lectura): 20 grupos de producto. Los de hosting usan
 * el módulo `plesk`; VPS KVM, dedicados, add-ons de Bare Metal, licencias y los servicios de agencia
 * son manuales (sin módulo). Varios grupos de agencia («The Squads», «Agencia Chiwake», «General»…)
 * mezclan alojamientos con servicios. Por eso se clasifica por tipo y nombre antes que por grupo:
 *
 *  1. IP adicional → Bare Metal / IP.
 *  2. Licencias de servidor (Plesk, cPanel, CloudLinux, Imunify, Windows) → Bare Metal / Licencias.
 *  3. «dedicado» en el nombre o el grupo → Bare Metal / Servidores dedicados.
 *  4. Tipo `server`, «VPS» en el nombre o el grupo → Bare Metal / VPS.
 *  5. Snapshot, backup o ampliación de disco del grupo Bare Metal → Bare Metal / complementos (se
 *     muestran junto a los VPS y dedicados).
 *  6. Alojamiento de correo (tipo hosting y «correo»/«mail») → Web Cloud / Correo.
 *  7. Tipo `hostingaccount`/`reselleraccount` o módulo `plesk` → Web Cloud / Alojamientos. Sin catálogo
 *     (tipo desconocido): si tiene servidor en WHMCS o «hosting/alojamiento/wordpress/reseller» en el
 *     nombre o el grupo.
 *  8. Lo demás → Otros: certificados SSL, licencias de software (plugins), servicios de dominio
 *     facturados como producto, y servicios de agencia (SEO, Ads, redes sociales, diseño…).
 *
 * Los dominios de verdad (GetClientsDomains) no pasan por aquí: son el universo Dominios.
 */

export type Universe = 'bare-metal' | 'web-cloud' | 'otros';

export type Section =
  | 'vps'
  | 'dedicated'
  | 'licenses'
  | 'ip'
  | 'baremetal-addon'
  | 'hosting'
  | 'email'
  | 'ssl'
  | 'software-license'
  | 'domain-service'
  | 'agency';

export interface Classification {
  universe: Universe;
  section: Section;
  /** Cómo se gestiona: `plesk` (hay API), `licensing` (módulo de licencias) o `manual` (ticket). */
  managedBy: 'plesk' | 'licensing' | 'manual';
}

export interface ProductFacts {
  productName: string;
  groupName: string;
  /** Tipo de producto de WHMCS (`hostingaccount`, `reselleraccount`, `server`, `other`), si se conoce. */
  type?: string | null;
  /** Módulo de aprovisionamiento, si se conoce. */
  module?: string | null;
  /** El servicio tiene servidor asignado en WHMCS (`serverid`): señal de producto con módulo. */
  hasServer?: boolean;
}

function norm(s: string | null | undefined): string {
  return (s ?? '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

export function classifyProduct(p: ProductFacts): Classification {
  const name = norm(p.productName);
  const group = norm(p.groupName);
  const type = norm(p.type);
  const mod = norm(p.module);
  // El único módulo con servidor en el WHMCS de Cloudin es `plesk`: sin catálogo, «tiene servidor» ⇒ Plesk.
  const managedBy: Classification['managedBy'] = mod === 'plesk' || (mod === '' && !!p.hasServer) ? 'plesk' : mod === 'licensing' ? 'licensing' : 'manual';
  const bm = (section: Section): Classification => ({ universe: 'bare-metal', section, managedBy });
  const wc = (section: Section): Classification => ({ universe: 'web-cloud', section, managedBy });
  const other = (section: Section): Classification => ({ universe: 'otros', section, managedBy });
  const isHostingType = type === 'hostingaccount' || type === 'reselleraccount';
  // Sin catálogo (solo GetClientsProducts) no hay tipo ni módulo: se deduce por servidor, nombre y grupo.
  const looksHosting = type === '' && (!!p.hasServer || /hosting|alojamiento|wordpress|reseller|cloud compute|\bcloud in\d/.test(`${name} ${group}`));

  if (/\bip(s|v4|v6)? (adicional|extra|failover)|^ips?\b|direccion(es)? ip/.test(name)) return bm('ip');
  if (/licencia.*(plesk|cpanel|cloudlinux|imunify|windows|whmcs)|(plesk|cpanel|cloudlinux|imunify).*licen/.test(name)) return bm('licenses');
  if (/dedicad/.test(name) || /dedicad/.test(group)) return bm('dedicated');
  if (type === 'server' || /\bc?vps\b/.test(name) || /\bvps\b/.test(group)) return bm('vps');
  if (/bare metal/.test(group) && /snapshot|backup|copia|ampliacion|almacenamiento|disco|ram|cpu/.test(name)) return bm('baremetal-addon');
  if (/bare metal/.test(group) && isHostingType) return bm('dedicated');
  if ((isHostingType || looksHosting || mod === 'plesk' || /correo/.test(group)) && (/correo|e-?mail\b|\bmail\b|buzon/.test(name) || /^correo/.test(group))) return wc('email');
  if (isHostingType || looksHosting || mod === 'plesk') return wc('hosting');
  if (/\bssl\b|certificado/.test(name)) return other('ssl');
  if (/licencia|license/.test(name) || /licencias/.test(group)) return other('software-license');
  if (/dominio|domain/.test(name)) return other('domain-service');
  return other('agency');
}

/** Etiquetas en español de cada sección (para badges y migas). */
export const SECTION_LABEL: Record<Section, string> = {
  vps: 'VPS',
  dedicated: 'Servidor dedicado',
  licenses: 'Licencia',
  ip: 'IP',
  'baremetal-addon': 'Complemento',
  hosting: 'Alojamiento',
  email: 'Correo',
  ssl: 'Certificado SSL',
  'software-license': 'Licencia de software',
  'domain-service': 'Servicio de dominio',
  agency: 'Servicio',
};
