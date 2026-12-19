import type { DnsRecord, NewDnsRecord } from '../providers/dns/types';

/**
 * Plantillas de correo para la zona DNS (pestaña «Zona DNS»): ponen los registros que pide cada
 * proveedor y quitan los que chocan (otros MX del dominio y el SPF anterior). Función pura: el cálculo
 * se prueba aquí y la acción solo aplica la lista.
 *
 * Fuentes (consultadas el 2026-12-19):
 *  - Google Workspace: MX único `smtp.google.com` (prioridad 1) y SPF `include:_spf.google.com`.
 *  - Microsoft 365: MX `<dominio-con-guiones>.mail.protection.outlook.com` (prioridad 0), CNAME
 *    `autodiscover` → `autodiscover.outlook.com` y SPF `include:spf.protection.outlook.com`.
 * La verificación del dominio (TXT que da cada proveedor) la añade el cliente a mano.
 */

export type MailTemplateId = 'google-workspace' | 'microsoft-365';

export const MAIL_TEMPLATES: { id: MailTemplateId; label: string; description: string }[] = [
  { id: 'google-workspace', label: 'Google Workspace', description: 'Gmail con tu dominio: MX de Google y SPF.' },
  { id: 'microsoft-365', label: 'Microsoft 365', description: 'Outlook / Exchange Online: MX, autodiscover y SPF.' },
];

export function templateRecords(id: MailTemplateId, zone: string): NewDnsRecord[] {
  if (id === 'google-workspace') {
    return [
      { type: 'MX', host: '@', value: 'smtp.google.com', ttl: 3600, priority: 1 },
      { type: 'TXT', host: '@', value: 'v=spf1 include:_spf.google.com ~all', ttl: 3600, priority: null },
    ];
  }
  const mx = `${zone.toLowerCase().replace(/\./g, '-')}.mail.protection.outlook.com`;
  return [
    { type: 'MX', host: '@', value: mx, ttl: 3600, priority: 0 },
    { type: 'CNAME', host: 'autodiscover', value: 'autodiscover.outlook.com', ttl: 3600, priority: null },
    { type: 'TXT', host: '@', value: 'v=spf1 include:spf.protection.outlook.com -all', ttl: 3600, priority: null },
  ];
}

export interface TemplatePlan {
  /** Registros actuales que se borran (ids del proveedor). */
  remove: DnsRecord[];
  /** Registros que se crean (los que ya existen iguales no se repiten). */
  add: NewDnsRecord[];
}

const same = (a: { type: string; host: string; value: string }, b: { type: string; host: string; value: string }) =>
  a.type === b.type && a.host === b.host && a.value.toLowerCase().replace(/\.$/, '') === b.value.toLowerCase().replace(/\.$/, '');

export function planTemplate(id: MailTemplateId, zone: string, current: readonly DnsRecord[]): TemplatePlan {
  const wanted = templateRecords(id, zone);
  const editable = current.filter(r => !r.readOnly);
  const clashes = (r: DnsRecord): boolean => {
    if (r.host === '@' && r.type === 'MX') return true;
    if (r.host === '@' && r.type === 'TXT' && /^v=spf1\b/i.test(r.value)) return true;
    if (id === 'microsoft-365' && r.host === 'autodiscover' && ['A', 'AAAA', 'CNAME'].includes(r.type)) return true;
    return false;
  };
  const remove = editable.filter(r => clashes(r) && !wanted.some(w => same(w, r)));
  const add = wanted.filter(w => !editable.some(r => same(w, r)));
  return { remove, add };
}
