import type { Service } from '../providers/billing/types';

/**
 * Especificaciones de un servicio de Bare Metal a partir de lo que guarda WHMCS: opciones configurables
 * (`configoptions`) y campos personalizados (`customfields`). Los VPS y dedicados de Cloudin no tienen
 * módulo, así que estos campos son la única fuente hasta que haya proveedor de infraestructura.
 *
 * SEGURIDAD: los campos personalizados de WHMCS pueden guardar la contraseña de root, una clave de licencia
 * o un token. El adaptador de WHMCS solo quita las CLAVES con nombre de secreto; aquí el secreto es el
 * VALOR de un campo cuyo NOMBRE parece secreto, así que se descarta por nombre antes de enseñar nada.
 */

export interface ServiceSpecs {
  cpu: string | null;
  ram: string | null;
  disk: string | null;
  os: string | null;
  location: string | null;
  bandwidth: string | null;
  /** Resto de opciones y campos (ya sin secretos ni vacíos). */
  other: { label: string; value: string }[];
}

const SECRET_NAME = /contrase|password|passwd|\bpass\b|clave|secret|token|api[ _-]?key|\bkey\b|licen[cs]e[ _-]?key|serial|\bpin\b|root|ssh|usuario|user(name)?|login|epp|auth/i;

/** ¿El nombre del campo sugiere que su valor es un secreto o un dato de acceso? */
export function isSecretFieldName(name: string): boolean {
  return SECRET_NAME.test(name);
}

function norm(s: string): string {
  return s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim();
}

/** WHMCS guarda en las opciones «1|4 GB» (id|texto) o solo el texto; se queda el texto. */
function cleanValue(value: string): string {
  const v = value.includes('|') ? value.split('|').slice(1).join('|') : value;
  return v.replace(/\s+/g, ' ').trim();
}

const RULES: { key: keyof Omit<ServiceSpecs, 'other'>; test: RegExp }[] = [
  { key: 'cpu', test: /\b(v?cpu|cores?|nucleos?|procesador|vcore)/ },
  { key: 'ram', test: /\b(ram|memoria)\b/ },
  { key: 'disk', test: /\b(disco|ssd|nvme|hdd|almacenamiento|storage)\b/ },
  { key: 'os', test: /(sistema operativo|\bs\.?o\.?\b|\bos\b|operating system|distribucion|imagen)/ },
  { key: 'location', test: /(ubicacion|localizacion|datacenter|centro de datos|region|location)/ },
  { key: 'bandwidth', test: /(ancho de banda|trafico|transferencia|bandwidth|puerto)/ },
];

export function extractSpecs(service: Pick<Service, 'configOptions' | 'customFields'>): ServiceSpecs {
  const specs: ServiceSpecs = { cpu: null, ram: null, disk: null, os: null, location: null, bandwidth: null, other: [] };
  const entries = [
    ...service.configOptions.map(o => ({ label: o.option, value: o.value })),
    ...service.customFields.map(f => ({ label: f.name, value: f.value })),
  ];
  for (const raw of entries) {
    const label = raw.label.replace(/\s+/g, ' ').trim();
    const value = cleanValue(raw.value);
    if (!label || !value || isSecretFieldName(label)) continue;
    const rule = RULES.find(r => r.test.test(norm(label)));
    if (rule && specs[rule.key] === null) specs[rule.key] = value;
    else if (specs.other.length < 12) specs.other.push({ label: label.slice(0, 60), value: value.slice(0, 120) });
  }
  return specs;
}

/** «2 vCPU · 4 GB RAM · 80 GB» o null si no hay nada. */
export function specsLine(s: Pick<ServiceSpecs, 'cpu' | 'ram' | 'disk'>): string | null {
  const parts = [s.cpu && withUnit(s.cpu, 'vCPU'), s.ram && withUnit(s.ram, 'RAM'), s.disk].filter((p): p is string => !!p);
  return parts.length ? parts.join(' · ') : null;
}

function withUnit(value: string, unit: string): string {
  return /^\d+(?:[.,]\d+)?$/.test(value) ? `${value} ${unit}` : unit === 'RAM' && !/ram/i.test(value) ? `${value} RAM` : value;
}

/** Memoria y disco en texto a partir de los datos del proveedor de infraestructura. */
export function formatMb(mb: number | null): string | null {
  if (mb === null) return null;
  return mb >= 1024 ? `${Math.round((mb / 1024) * 10) / 10} GB`.replace('.', ',') : `${mb} MB`;
}
