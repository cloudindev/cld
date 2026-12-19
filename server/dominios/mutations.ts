import 'server-only';
import { z } from 'zod';
import { audit } from '../audit';
import { isRecentlyAuthenticated } from '../auth/reauth';
import { NotOwnedError, requireOwnedDomainByName } from '../guards/ownership';
import { log } from '../log';
import type { PanelContext } from '../panel/context';
import { billing, registrarFor } from '../providers';
import type { Domain } from '../providers/billing/types';
import { EXTERNAL_DNS_MESSAGE } from '../providers/dns/resolve';
import type { DnsCapability, DnsProvider } from '../providers/dns/types';
import { isProviderError, ProviderError, unsupported } from '../providers/errors';
import { UNKNOWN_REGISTRAR_MESSAGE } from '../providers/registrar/resolve';
import type { ContactRole, RegistrarCapability, RegistrarProvider } from '../providers/registrar/types';
import { enforceRateLimit } from '../security/limits';
import { RateLimitedError } from '../security/rate-limit';
import { planTemplate, type MailTemplateId } from './templates';
import {
  contactRoleSchema,
  contactSchema,
  dnsRecordInputSchema,
  dsRecordSchema,
  fieldErrors,
  glueRecordSchema,
  mailForwardSchema,
  nameserversSchema,
  toNewDnsRecord,
  webRedirectSchema,
  yearsSchema,
} from './validation';
import { canRequestRenewal, recordTypesFor } from './view';
import { resolveZone } from './zone';
import { toFqdn } from '../providers/dns/names';

/**
 * Acciones del área «dominios». Todas pasan por `runDomainOp`, que hace SIEMPRE y en este orden:
 *  1. guarda de propiedad con el nombre que llega del formulario (sin validar) → `Domain` de WHMCS;
 *  2. zod sobre la entrada de esa acción;
 *  3. si es sensible: re-autenticación reciente (si no, `code: 'reauth'`) y límite `sensitive`;
 *     si no: límite `write`;
 *  4. proveedor del registro (`billing()`, `registrarFor(domain)`, zona por `resolveZone(domain)`);
 *  5. auditoría con antes/después (sin secretos: el authcode nunca se guarda).
 * El `ctx` lo pone la Server Action con `requireActionContext()`; nunca sale del formulario.
 */

export type DomainActionCode = 'reauth' | 'writes_disabled' | 'unsupported' | 'invalid' | 'rate_limited' | 'not_found' | 'error';

export interface DomainActionResult {
  ok: boolean;
  message?: string;
  error?: string;
  code?: DomainActionCode;
  fields?: Record<string, string>;
  /** Solo en `authcode`: se enseña una vez y no se guarda. */
  authCode?: string;
  invoiceId?: number | null;
}

interface OpResult {
  message: string;
  before?: unknown;
  after?: unknown;
  extra?: Pick<DomainActionResult, 'authCode' | 'invoiceId'>;
}

interface OpDef<S extends z.ZodTypeAny> {
  audit: string;
  sensitive: boolean | ((input: z.output<S>) => boolean);
  schema: S;
  run: (domain: Domain, input: z.output<S>) => Promise<OpResult>;
}

function op<S extends z.ZodTypeAny>(def: OpDef<S>): OpDef<S> {
  return def;
}

const boolField = z.union([z.boolean(), z.enum(['true', 'false', 'on', 'off', '1', '0'])]).transform(v => v === true || v === 'true' || v === 'on' || v === '1');
const recordId = z.string().trim().min(1).max(400);

// ─── proveedores con su comprobación de capacidad ───────────────────────────

/** Rechazo con explicación propia para el cliente (registrador desconocido, zona externa…). */
export class DomainRefusal extends Error {
  constructor(readonly customerMessage: string) {
    super('acción no disponible para este dominio');
    this.name = 'DomainRefusal';
  }
}

async function registrarWith(domain: Domain, cap: RegistrarCapability, action: string): Promise<RegistrarProvider> {
  const { provider, resolution } = await registrarFor(domain);
  if (!provider) throw new DomainRefusal(resolution.kind === 'unknown' && resolution.message ? resolution.message : UNKNOWN_REGISTRAR_MESSAGE);
  if (!provider.capabilities.includes(cap)) throw unsupported(provider.name, action);
  return provider;
}

async function zoneWith(domain: Domain, cap: DnsCapability, action: string): Promise<DnsProvider> {
  const zone = await resolveZone(domain);
  if (zone.provider.readOnly) throw new DomainRefusal(EXTERNAL_DNS_MESSAGE[zone.resolution.reason] || EXTERNAL_DNS_MESSAGE['third-party']);
  if (!zone.provider.capabilities.includes(cap)) throw unsupported('dns', action);
  return zone.provider;
}

// ─── las acciones ───────────────────────────────────────────────────────────

const OPS = {
  autorenew: op({
    audit: 'dominio.autorrenovacion.cambiar',
    sensitive: false,
    schema: z.object({ enabled: boolField }),
    run: async (d, i) => {
      await billing().setDomainAutoRenew(d.domainId, i.enabled);
      return { message: i.enabled ? 'Renovación automática activada.' : 'Renovación automática desactivada.', before: { autoRenew: d.autoRenew }, after: { autoRenew: i.enabled } };
    },
  }),

  renew: op({
    audit: 'dominio.renovacion.pedir',
    sensitive: false,
    schema: z.object({ years: yearsSchema }),
    run: async (d, i) => {
      if (!canRequestRenewal(d)) throw unsupported('whmcs', 'renew');
      const { invoiceId } = await billing().renewDomain(d.domainId, i.years);
      return {
        message: invoiceId ? `Hemos generado la factura de la renovación (${i.years} ${i.years === 1 ? 'año' : 'años'}). Se renueva en cuanto se pague.` : 'Renovación pedida.',
        after: { years: i.years, invoiceId },
        extra: { invoiceId },
      };
    },
  }),

  nameservers: op({
    audit: 'dominio.ns.cambiar',
    sensitive: true,
    schema: z.object({ nameservers: nameserversSchema }),
    run: async (d, i) => {
      const p = await registrarWith(d, 'nameservers', 'setNameservers');
      const before = await p.getNameservers(d.domain).catch(() => null);
      await p.setNameservers(d.domain, i.nameservers);
      return { message: 'Servidores DNS actualizados. El cambio puede tardar unas horas en verse en todo internet.', before: { nameservers: before }, after: { nameservers: i.nameservers } };
    },
  }),

  lock: op({
    audit: 'dominio.bloqueo.cambiar',
    sensitive: (i: { locked: boolean }) => !i.locked,
    schema: z.object({ locked: boolField }),
    run: async (d, i) => {
      const p = await registrarWith(d, 'lock', 'setLock');
      await p.setLock(d.domain, i.locked);
      return { message: i.locked ? 'Dominio bloqueado contra transferencias.' : 'Dominio desbloqueado. Vuelve a bloquearlo si no vas a transferirlo.', after: { locked: i.locked } };
    },
  }),

  authcode: op({
    audit: 'dominio.authcode.ver',
    sensitive: true,
    schema: z.object({}),
    run: async d => {
      const p = await registrarWith(d, 'authcode', 'getAuthCode');
      const code = await p.getAuthCode(d.domain);
      // El código va solo a la respuesta (una vez). Ni auditoría ni logs.
      return { message: 'Este es el código de transferencia. No lo compartas: con él se puede llevar el dominio a otro proveedor.', extra: { authCode: code } };
    },
  }),

  contacts: op({
    audit: 'dominio.contactos.cambiar',
    sensitive: true,
    schema: z.object({ role: contactRoleSchema, contact: contactSchema }),
    run: async (d, i) => {
      const p = await registrarWith(d, 'contacts', 'updateContacts');
      const before = await p.getContacts(d.domain).catch(() => ({}) as Partial<Record<ContactRole, unknown>>);
      const prev = (before as Record<string, Record<string, unknown> | undefined>)[i.role];
      const changed = prev ? Object.keys(i.contact).filter(k => String(prev[k] ?? '') !== String((i.contact as Record<string, unknown>)[k] ?? '')) : Object.keys(i.contact);
      await p.updateContacts(d.domain, { [i.role]: i.contact });
      // En la auditoría, qué campos cambian; no los datos personales.
      return { message: 'Contacto actualizado. Algunos registros envían un email para confirmar el cambio de titular.', after: { role: i.role, changed } };
    },
  }),

  privacy: op({
    audit: 'dominio.privacidad.cambiar',
    sensitive: false,
    schema: z.object({ enabled: boolField }),
    run: async (d, i) => {
      const p = await registrarWith(d, 'privacy', 'setPrivacy');
      await p.setPrivacy(d.domain, i.enabled);
      return { message: i.enabled ? 'Privacidad del whois activada.' : 'Privacidad del whois desactivada: tus datos se verán en el whois público.', after: { privacy: i.enabled } };
    },
  }),

  'ds.add': op({
    audit: 'dominio.dnssec.anadir',
    sensitive: true,
    schema: dsRecordSchema,
    run: async (d, i) => {
      const p = await registrarWith(d, 'dnssec', 'addDsRecord');
      await p.addDsRecord(d.domain, i);
      return { message: 'Registro DS añadido.', after: { keyTag: i.keyTag, algorithm: i.algorithm, digestType: i.digestType } };
    },
  }),

  'ds.remove': op({
    audit: 'dominio.dnssec.quitar',
    sensitive: true,
    schema: dsRecordSchema,
    run: async (d, i) => {
      const p = await registrarWith(d, 'dnssec', 'removeDsRecord');
      const exists = (await p.listDsRecords(d.domain)).some(r => r.keyTag === i.keyTag && r.digest.toUpperCase() === i.digest);
      if (!exists) throw new ProviderError('DS no encontrado', { provider: p.name, action: 'removeDsRecord', kind: 'not_found' });
      await p.removeDsRecord(d.domain, i);
      return { message: 'Registro DS quitado.', before: { keyTag: i.keyTag } };
    },
  }),

  'glue.add': op({
    audit: 'dominio.glue.anadir',
    sensitive: true,
    schema: glueRecordSchema,
    run: async (d, i) => {
      const p = await registrarWith(d, 'glue', 'addGlueRecord');
      if (!p.addGlueRecord) throw unsupported(p.name, 'addGlueRecord');
      const host = i.host.includes('.') ? i.host : `${i.host}.${d.domain}`;
      if (!host.endsWith(`.${d.domain}`)) throw new ProviderError('glue fuera del dominio', { provider: p.name, action: 'addGlueRecord', kind: 'api_error' });
      await p.addGlueRecord(d.domain, { host, ips: [i.ipv4, ...(i.ipv6 ? [i.ipv6] : [])] });
      return { message: 'Servidor DNS propio (glue) creado.', after: { host } };
    },
  }),

  'glue.remove': op({
    audit: 'dominio.glue.quitar',
    sensitive: true,
    schema: z.object({ host: z.string().trim().toLowerCase().max(253) }),
    run: async (d, i) => {
      const p = await registrarWith(d, 'glue', 'removeGlueRecord');
      if (!p.removeGlueRecord) throw unsupported(p.name, 'removeGlueRecord');
      if (!(await p.listGlueRecords(d.domain)).some(g => g.host === i.host)) throw new ProviderError('glue no encontrado', { provider: p.name, action: 'removeGlueRecord', kind: 'not_found' });
      await p.removeGlueRecord(d.domain, i.host);
      return { message: 'Servidor DNS propio quitado.', before: { host: i.host } };
    },
  }),

  'record.add': op({
    audit: 'dominio.zona.anadir',
    sensitive: false,
    schema: dnsRecordInputSchema,
    run: async (d, i) => {
      const dns = await zoneWith(d, 'records', 'addRecord');
      if (!recordTypesFor(dns.kind).includes(i.type)) throw unsupported('dns', `addRecord:${i.type}`);
      const record = toNewDnsRecord(i);
      await dns.addRecord(d.domain, record);
      return { message: `Registro ${record.type} añadido. Los cambios tardan unos minutos en propagarse.`, after: record };
    },
  }),

  'record.update': op({
    audit: 'dominio.zona.cambiar',
    sensitive: false,
    schema: z.intersection(z.object({ id: recordId }), dnsRecordInputSchema),
    run: async (d, i) => {
      const dns = await zoneWith(d, 'records', 'updateRecord');
      if (!recordTypesFor(dns.kind).includes(i.type)) throw unsupported('dns', `updateRecord:${i.type}`);
      const before = (await dns.listRecords(d.domain)).find(r => r.id === i.id);
      if (!before || before.readOnly) throw new ProviderError('registro no encontrado', { provider: 'dns', action: 'updateRecord', kind: 'not_found' });
      const record = toNewDnsRecord(i);
      await dns.updateRecord(d.domain, i.id, record);
      return { message: 'Registro actualizado.', before, after: record };
    },
  }),

  'record.delete': op({
    audit: 'dominio.zona.borrar',
    sensitive: false,
    schema: z.object({ id: recordId }),
    run: async (d, i) => {
      const dns = await zoneWith(d, 'records', 'deleteRecord');
      const before = (await dns.listRecords(d.domain)).find(r => r.id === i.id);
      if (!before || before.readOnly) throw new ProviderError('registro no encontrado', { provider: 'dns', action: 'deleteRecord', kind: 'not_found' });
      await dns.deleteRecord(d.domain, i.id);
      return { message: `Registro ${before.type} borrado.`, before };
    },
  }),

  'zone.template': op({
    audit: 'dominio.zona.plantilla',
    sensitive: false,
    schema: z.object({ template: z.enum(['google-workspace', 'microsoft-365']) }),
    run: async (d, i) => {
      const dns = await zoneWith(d, 'records', 'applyTemplate');
      const plan = planTemplate(i.template as MailTemplateId, d.domain, await dns.listRecords(d.domain));
      if (plan.add.some(r => !recordTypesFor(dns.kind).includes(r.type))) throw unsupported('dns', 'applyTemplate');
      // Primero se crean los nuevos y luego se quitan los viejos: si algo falla, el correo no se queda sin MX.
      for (const r of plan.add) await dns.addRecord(d.domain, r);
      for (const r of plan.remove) await dns.deleteRecord(d.domain, r.id);
      return { message: `Plantilla aplicada: ${plan.add.length} registros añadidos y ${plan.remove.length} quitados. Añade también el registro de verificación que te dé el proveedor.`, before: plan.remove, after: plan.add };
    },
  }),

  'zone.reset': op({
    audit: 'dominio.zona.restaurar',
    sensitive: true,
    schema: z.object({ confirm: z.literal('RESTAURAR', { errorMap: () => ({ message: 'Escribe RESTAURAR para confirmar.' }) }) }),
    run: async d => {
      const dns = await zoneWith(d, 'reset', 'resetZone');
      const before = await dns.listRecords(d.domain).catch(() => null);
      await dns.resetZone(d.domain);
      return { message: 'Zona restaurada a la configuración por defecto.', before };
    },
  }),

  'redirect.add': op({
    audit: 'dominio.redireccion.anadir',
    sensitive: false,
    schema: webRedirectSchema,
    run: async (d, i) => {
      const dns = await zoneWith(d, 'web-redirects', 'addWebRedirect');
      // DonDominio pide el origen como URL; el resto, el subdominio.
      const source = dns.kind === 'dondominio' ? `http://${toFqdn(i.source, d.domain)}/` : i.source;
      await dns.addWebRedirect(d.domain, { source, target: i.target, type: i.type });
      return { message: 'Redirección creada.', after: { source, target: i.target, type: i.type } };
    },
  }),

  'redirect.delete': op({
    audit: 'dominio.redireccion.borrar',
    sensitive: false,
    schema: z.object({ id: recordId }),
    run: async (d, i) => {
      const dns = await zoneWith(d, 'web-redirects', 'deleteWebRedirect');
      const before = (await dns.listWebRedirects(d.domain)).find(r => r.id === i.id);
      if (!before) throw new ProviderError('redirección no encontrada', { provider: 'dns', action: 'deleteWebRedirect', kind: 'not_found' });
      await dns.deleteWebRedirect(d.domain, i.id);
      return { message: 'Redirección borrada.', before };
    },
  }),

  'forward.add': op({
    audit: 'dominio.reenvio.anadir',
    sensitive: false,
    schema: mailForwardSchema,
    run: async (d, i) => {
      const dns = await zoneWith(d, 'mail-forwards', 'addMailForward');
      await dns.addMailForward(d.domain, { from: i.from, to: i.to });
      return { message: 'Redirección de correo creada.', after: { from: i.from, count: i.to.length } };
    },
  }),

  'forward.delete': op({
    audit: 'dominio.reenvio.borrar',
    sensitive: false,
    schema: z.object({ id: recordId }),
    run: async (d, i) => {
      const dns = await zoneWith(d, 'mail-forwards', 'deleteMailForward');
      const before = (await dns.listMailForwards(d.domain)).find(f => f.id === i.id);
      if (!before) throw new ProviderError('reenvío no encontrado', { provider: 'dns', action: 'deleteMailForward', kind: 'not_found' });
      await dns.deleteMailForward(d.domain, i.id);
      return { message: 'Redirección de correo borrada.', before: { from: before.from } };
    },
  }),

  parking: op({
    audit: 'dominio.parking.cambiar',
    sensitive: false,
    schema: z.object({ enabled: boolField }),
    run: async (d, i) => {
      const dns = await zoneWith(d, 'parking', 'setParking');
      if (!dns.setParking) throw unsupported('dns', 'setParking');
      await dns.setParking(d.domain, i.enabled);
      return { message: i.enabled ? 'Página de parking activada.' : 'Página de parking desactivada.', after: { parking: i.enabled } };
    },
  }),
} as const;

export type DomainOp = keyof typeof OPS;
export const DOMAIN_OPS = Object.keys(OPS) as DomainOp[];

function failure(error: unknown): DomainActionResult {
  if (error instanceof DomainRefusal) return { ok: false, code: 'unsupported', error: error.customerMessage };
  if (error instanceof RateLimitedError) return { ok: false, code: 'rate_limited', error: error.customerMessage };
  if (isProviderError(error)) {
    if (error.kind === 'writes_disabled') return { ok: false, code: 'writes_disabled', error: error.customerMessage };
    if (error.kind === 'unsupported') {
      return { ok: false, code: 'unsupported', error: 'Esta opción no está disponible para este dominio. Si la necesitas, abre un ticket y lo hacemos por ti.' };
    }
    if (error.kind === 'not_configured' || error.kind === 'permission_denied') return { ok: false, code: 'writes_disabled', error: error.customerMessage };
    if (error.kind === 'not_found') return { ok: false, code: 'not_found', error: 'Ese elemento ya no existe. Recarga la página.' };
    return { ok: false, code: 'error', error: error.customerMessage };
  }
  return { ok: false, code: 'error', error: 'Ha ocurrido un error inesperado. Inténtalo de nuevo o abre un ticket.' };
}

/**
 * Ejecuta una acción sobre un dominio del cliente de la sesión. `rawDomain` e `input` llegan del
 * formulario SIN validar.
 */
export async function runDomainOp(ctx: PanelContext, opName: unknown, rawDomain: unknown, input: unknown): Promise<DomainActionResult> {
  const name = z.enum(DOMAIN_OPS as [DomainOp, ...DomainOp[]]).safeParse(opName);
  if (!name.success) return { ok: false, code: 'invalid', error: 'Acción no válida.' };
  const def = OPS[name.data] as OpDef<z.ZodTypeAny>;

  let domain: Domain;
  try {
    domain = await requireOwnedDomainByName(ctx, rawDomain);
  } catch (error) {
    if (error instanceof NotOwnedError) return { ok: false, code: 'not_found', error: 'No encontramos ese dominio en tu cuenta.' };
    return failure(error);
  }

  const parsed = def.schema.safeParse(input ?? {});
  if (!parsed.success) {
    const { summary, fields } = fieldErrors(parsed.error);
    return { ok: false, code: 'invalid', error: summary, fields };
  }

  const sensitive = typeof def.sensitive === 'function' ? def.sensitive(parsed.data) : def.sensitive;
  if (sensitive && !isRecentlyAuthenticated(ctx)) {
    return { ok: false, code: 'reauth', error: 'Por seguridad, confirma tu contraseña para hacer este cambio.' };
  }

  const base = { accountId: ctx.accountId, whmcsClientId: ctx.clientId, action: def.audit, targetType: 'domain', targetId: domain.domainId } as const;
  try {
    await enforceRateLimit(sensitive ? 'sensitive' : 'write', ctx.accountId);
    const r = await def.run(domain, parsed.data);
    await audit({ ...base, result: 'success', before: r.before, after: r.after });
    return { ok: true, message: r.message, ...r.extra };
  } catch (error) {
    const detail = isProviderError(error) ? error.detail : error instanceof RateLimitedError ? 'rate_limited' : error instanceof Error ? error.name : 'error';
    const expected = error instanceof DomainRefusal || (isProviderError(error) && ['writes_disabled', 'unsupported', 'not_configured', 'not_found'].includes(error.kind));
    if (!expected) log.warn('dominios.op_failed', { op: name.data, detail });
    await audit({ ...base, result: expected ? 'skipped' : 'failure', detail });
    return failure(error);
  }
}
