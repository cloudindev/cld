import 'server-only';
import { z, type ZodTypeDef } from 'zod';
import { audit } from '../audit';
import { isRecentlyAuthenticated } from '../auth/reauth-core';
import { NotOwnedError } from '../guards/ownership-core';
import { requireActionContext, UnauthenticatedError, type PanelContext } from '../panel/context';
import type { ClassifiedService } from '../panel/services';
import { billing, hosting } from '../providers';
import { isProviderError, ProviderError } from '../providers/errors';
import type { SubscriptionRef } from '../providers/hosting/types';
import { enforceRateLimit } from '../security/limits';
import { RateLimitedError } from '../security/rate-limit';
import type { HostingActionState } from './action-state';
import { ownedSubscription } from './hosting';
import { isSensitive, isWritable } from './policy';
import {
  addressListSchema,
  aliasListSchema,
  checkboxSchema,
  databaseLoginSchema,
  databaseNameSchema,
  domainNameSchema,
  emailSchema,
  fieldErrors,
  ftpLoginSchema,
  homePathSchema,
  idSchema,
  localPartSchema,
  mailboxAddressSchema,
  passwordFor,
  passwordSchema,
  phpSettingsSchema,
  protectedPathSchema,
  protectedUserSchema,
  quotaSchema,
  realmSchema,
  subdomainLabelSchema,
  wpInstallSchema,
} from './schemas';

/**
 * Lógica de las Server Actions de Web Cloud (los envoltorios `'use server'` están en
 * app/panel/web-cloud/actions.ts). Todas pasan por `runHostingAction`, que hace, en este orden:
 *
 *  1. sesión (`requireActionContext`);
 *  2. guarda de propiedad del servicio y de su suscripción (`ownedSubscription` → `requireOwnedSubscription`)
 *     con el `serviceId` SIN VALIDAR del formulario: si no es del cliente, se audita y se responde
 *     «no encontrado» sin llamar a Plesk;
 *  3. alojamiento activo (suspendido = solo lectura);
 *  4. zod sobre los campos;
 *  5. si es sensible: identidad confirmada hace menos de 10 min (si no, `needsReauth`);
 *  6. límite de uso (`sensitive` o `write`, por cuenta);
 *  7. llamada al proveedor (con la `SubscriptionRef` del guarda; el proveedor vuelve a comprobar que el
 *     buzón, la base de datos… es de esa suscripción) y auditoría del resultado.
 * Errores: solo `customerMessage`. `writes_disabled` → aviso «todavía no disponible» (y auditoría `skipped`).
 */

interface RunArgs<I> {
  ctx: PanelContext;
  service: ClassifiedService;
  ref: SubscriptionRef;
  input: I;
}

export interface HostingActionSpec<I> {
  /** Nombre de auditoría `webcloud.<objeto>.<verbo>`. */
  action: string;
  targetType: string;
  schema: z.ZodType<I, ZodTypeDef, unknown>;
  /** Campos del formulario → objeto que valida `schema`. */
  input: (form: FormData) => unknown;
  /** Identificador del objeto para la auditoría (sin contraseñas). */
  target?: (input: I, ref: SubscriptionRef) => string;
  run: (args: RunArgs<I>) => Promise<{ message: string; after?: unknown }>;
}

const str = (form: FormData, key: string): string | undefined => {
  const v = form.get(key);
  return typeof v === 'string' ? v : undefined;
};

function fail(message: string, extra: Partial<HostingActionState> = {}): HostingActionState {
  return { status: 'error', message, at: Date.now(), ...extra };
}

export async function runHostingAction<I>(spec: HostingActionSpec<I>, form: FormData): Promise<HostingActionState> {
  let ctx: PanelContext;
  try {
    ctx = await requireActionContext();
  } catch (error) {
    if (error instanceof UnauthenticatedError) return fail('Tu sesión ha caducado. Vuelve a iniciar sesión.');
    throw error;
  }

  let owned: { service: ClassifiedService; ref: SubscriptionRef };
  try {
    owned = await ownedSubscription(ctx, form.get('serviceId'));
  } catch (error) {
    if (error instanceof NotOwnedError) return fail('No encontramos ese alojamiento en tu cuenta.');
    return fail('No hemos podido comprobar el alojamiento. Inténtalo de nuevo en unos minutos.');
  }
  const { service, ref } = owned;
  if (!isWritable(service)) return fail('Este alojamiento está suspendido: mientras tanto no se puede cambiar nada. Revisa tus facturas pendientes o abre un ticket.');

  const parsed = spec.schema.safeParse(spec.input(form));
  if (!parsed.success) return fail('Revisa los datos marcados.', { fieldErrors: fieldErrors(parsed.error) });
  const input = parsed.data;

  const sensitive = isSensitive(spec.action);
  if (sensitive && !isRecentlyAuthenticated(ctx)) return fail('Por seguridad, confirma que eres tú antes de continuar.', { needsReauth: true });

  try {
    await enforceRateLimit(sensitive ? 'sensitive' : 'write', ctx.accountId);
  } catch (error) {
    if (error instanceof RateLimitedError) return fail(error.customerMessage);
    throw error;
  }

  const targetId = `${service.serviceId}${spec.target ? `:${spec.target(input, ref)}` : ''}`.slice(0, 200);
  const base = { accountId: ctx.accountId, whmcsClientId: ctx.clientId, action: spec.action, targetType: spec.targetType, targetId };
  try {
    const { message, after } = await spec.run({ ctx, service, ref, input });
    await audit({ ...base, result: 'success', after });
    // Sin revalidatePath: el formulario pide `router.refresh()` al recibir el «ok» (ver ActionForm). Con
    // revalidatePath la respuesta de la acción traía el árbol entero y la transición no terminaba.
    return { status: 'ok', message, at: Date.now() };
  } catch (error) {
    if (isProviderError(error) && error.kind === 'writes_disabled') {
      await audit({ ...base, result: 'skipped', detail: error.detail });
      return fail(error.customerMessage, { writesDisabled: true });
    }
    await audit({ ...base, result: 'failure', detail: isProviderError(error) ? error.detail : error instanceof Error ? error.name : 'error' });
    if (isProviderError(error)) return fail(error.kind === 'not_found' ? 'No encontramos ese elemento en este alojamiento.' : error.customerMessage);
    return fail('Ha ocurrido un error inesperado. Inténtalo de nuevo o abre un ticket.');
  }
}

// ─── correo ─────────────────────────────────────────────────────────────────

/** El buzón del formulario tiene que ser del dominio de la suscripción (y el proveedor comprueba que existe). */
function ownAddress(address: string, ref: SubscriptionRef): string {
  if (!address.endsWith(`@${ref.domain.toLowerCase()}`)) throw new ProviderError('buzón de otro dominio', { provider: 'plesk', action: 'mailbox', kind: 'not_found' });
  return address;
}

export const createMailbox = (form: FormData) =>
  runHostingAction(
    {
      action: 'webcloud.buzon.crear',
      targetType: 'mailbox',
      schema: z.object({ localPart: localPartSchema, password: z.string(), quotaMb: quotaSchema }).superRefine((v, c) => {
        const r = passwordFor(v.localPart).safeParse(v.password);
        if (!r.success) c.addIssue({ code: 'custom', path: ['password'], message: r.error.issues[0]!.message });
      }),
      input: f => ({ localPart: str(f, 'localPart') ?? '', password: str(f, 'password') ?? '', quotaMb: str(f, 'quotaMb') ?? '' }),
      target: (i, ref) => `${i.localPart}@${ref.domain}`,
      run: async ({ ref, input }) => {
        await hosting().createMailbox(ref, { localPart: input.localPart, domain: ref.domain, password: input.password, quotaMb: input.quotaMb ?? undefined });
        return { message: `Buzón ${input.localPart}@${ref.domain} creado.`, after: { quotaMb: input.quotaMb } };
      },
    },
    form,
  );

const addressInput = (f: FormData) => ({ address: str(f, 'address') ?? '' });

export const changeMailboxPassword = (form: FormData) =>
  runHostingAction(
    {
      action: 'webcloud.buzon.contrasena',
      targetType: 'mailbox',
      schema: z.object({ address: mailboxAddressSchema, password: passwordSchema }),
      input: f => ({ ...addressInput(f), password: str(f, 'password') ?? '' }),
      target: i => i.address,
      run: async ({ ref, input }) => {
        await hosting().updateMailbox(ref, ownAddress(input.address, ref), { password: input.password });
        return { message: 'Contraseña cambiada. Actualízala también en tus programas de correo.' };
      },
    },
    form,
  );

export const updateMailboxQuota = (form: FormData) =>
  runHostingAction(
    {
      action: 'webcloud.buzon.cuota',
      targetType: 'mailbox',
      schema: z.object({ address: mailboxAddressSchema, quotaMb: quotaSchema }),
      input: f => ({ ...addressInput(f), quotaMb: str(f, 'quotaMb') ?? '' }),
      target: i => i.address,
      run: async ({ ref, input }) => {
        await hosting().updateMailbox(ref, ownAddress(input.address, ref), { quotaMb: input.quotaMb });
        return { message: 'Tamaño del buzón actualizado.', after: { quotaMb: input.quotaMb } };
      },
    },
    form,
  );

export const updateMailboxAliases = (form: FormData) =>
  runHostingAction(
    {
      action: 'webcloud.buzon.alias',
      targetType: 'mailbox',
      schema: z.object({ address: mailboxAddressSchema, aliases: aliasListSchema }),
      input: f => ({ ...addressInput(f), aliases: str(f, 'aliases') ?? '' }),
      target: i => i.address,
      run: async ({ ref, input }) => {
        const address = ownAddress(input.address, ref);
        const local = address.split('@')[0];
        const aliases = [...new Set(input.aliases.filter(a => a !== local))].map(a => `${a}@${ref.domain}`);
        await hosting().updateMailbox(ref, address, { aliases });
        return { message: aliases.length ? 'Alias guardados.' : 'Alias quitados.', after: { aliases } };
      },
    },
    form,
  );

export const updateMailboxForwarding = (form: FormData) =>
  runHostingAction(
    {
      action: 'webcloud.buzon.reenvio',
      targetType: 'mailbox',
      schema: z
        .object({ address: mailboxAddressSchema, enabled: checkboxSchema, addresses: addressListSchema })
        .refine(v => !v.enabled || v.addresses.length > 0, { message: 'Escribe al menos una dirección.', path: ['addresses'] })
        .refine(v => !v.addresses.includes(v.address), { message: 'No puedes reenviar el buzón a sí mismo.', path: ['addresses'] }),
      input: f => ({ ...addressInput(f), enabled: str(f, 'enabled'), addresses: str(f, 'addresses') ?? '' }),
      target: i => i.address,
      run: async ({ ref, input }) => {
        await hosting().updateMailbox(ref, ownAddress(input.address, ref), { forwarding: { enabled: input.enabled, addresses: input.addresses, keepCopy: true } });
        return { message: input.enabled ? 'Reenvío activado.' : 'Reenvío desactivado.', after: { enabled: input.enabled, count: input.addresses.length } };
      },
    },
    form,
  );

export const updateMailboxAutoresponder = (form: FormData) =>
  runHostingAction(
    {
      action: 'webcloud.buzon.autorrespuesta',
      targetType: 'mailbox',
      schema: z
        .object({ address: mailboxAddressSchema, enabled: checkboxSchema, subject: z.string().trim().max(200, 'Máximo 200 caracteres.'), text: z.string().trim().max(4000, 'Máximo 4000 caracteres.') })
        .refine(v => !v.enabled || v.text.length > 0, { message: 'Escribe el mensaje de respuesta.', path: ['text'] }),
      input: f => ({ ...addressInput(f), enabled: str(f, 'enabled'), subject: str(f, 'subject') ?? '', text: str(f, 'text') ?? '' }),
      target: i => i.address,
      run: async ({ ref, input }) => {
        await hosting().updateMailbox(ref, ownAddress(input.address, ref), { autoresponder: { enabled: input.enabled, subject: input.subject, text: input.text } });
        return { message: input.enabled ? 'Respuesta automática activada.' : 'Respuesta automática desactivada.', after: { enabled: input.enabled } };
      },
    },
    form,
  );

export const updateMailboxAntispam = (form: FormData) =>
  runHostingAction(
    {
      action: 'webcloud.buzon.antispam',
      targetType: 'mailbox',
      schema: z.object({ address: mailboxAddressSchema, enabled: checkboxSchema }),
      input: f => ({ ...addressInput(f), enabled: str(f, 'enabled') }),
      target: i => i.address,
      run: async ({ ref, input }) => {
        await hosting().updateMailbox(ref, ownAddress(input.address, ref), { antispam: input.enabled });
        return { message: input.enabled ? 'Filtro antispam activado.' : 'Filtro antispam desactivado.', after: { antispam: input.enabled } };
      },
    },
    form,
  );

export const deleteMailbox = (form: FormData) =>
  runHostingAction(
    {
      action: 'webcloud.buzon.borrar',
      targetType: 'mailbox',
      schema: z.object({ address: mailboxAddressSchema }),
      input: addressInput,
      target: i => i.address,
      run: async ({ ref, input }) => {
        await hosting().deleteMailbox(ref, ownAddress(input.address, ref));
        return { message: `Buzón ${input.address} borrado.` };
      },
    },
    form,
  );

// ─── FTP ────────────────────────────────────────────────────────────────────

export const createFtpUser = (form: FormData) =>
  runHostingAction(
    {
      action: 'webcloud.ftp.crear',
      targetType: 'ftp',
      schema: z.object({ login: ftpLoginSchema, password: z.string(), home: homePathSchema }).superRefine((v, c) => {
        const r = passwordFor(v.login).safeParse(v.password);
        if (!r.success) c.addIssue({ code: 'custom', path: ['password'], message: r.error.issues[0]!.message });
      }),
      input: f => ({ login: str(f, 'login') ?? '', password: str(f, 'password') ?? '', home: str(f, 'home') ?? '/httpdocs' }),
      target: i => i.login,
      run: async ({ ref, input }) => {
        await hosting().createFtpUser(ref, { login: input.login, password: input.password, home: input.home });
        return { message: `Cuenta FTP ${input.login} creada.`, after: { home: input.home } };
      },
    },
    form,
  );

export const changeFtpPassword = (form: FormData) =>
  runHostingAction(
    {
      action: 'webcloud.ftp.contrasena',
      targetType: 'ftp',
      schema: z.object({ login: ftpLoginSchema, password: passwordSchema }),
      input: f => ({ login: str(f, 'login') ?? '', password: str(f, 'password') ?? '' }),
      target: i => i.login,
      run: async ({ ref, input }) => {
        await hosting().updateFtpUser(ref, input.login, { password: input.password });
        return { message: 'Contraseña de FTP cambiada.' };
      },
    },
    form,
  );

export const deleteFtpUser = (form: FormData) =>
  runHostingAction(
    {
      action: 'webcloud.ftp.borrar',
      targetType: 'ftp',
      schema: z.object({ login: ftpLoginSchema }),
      input: f => ({ login: str(f, 'login') ?? '' }),
      target: i => i.login,
      run: async ({ ref, input }) => {
        await hosting().deleteFtpUser(ref, input.login);
        return { message: `Cuenta FTP ${input.login} borrada.` };
      },
    },
    form,
  );

// ─── bases de datos ─────────────────────────────────────────────────────────

export const createDatabase = (form: FormData) =>
  runHostingAction(
    {
      action: 'webcloud.bd.crear',
      targetType: 'database',
      schema: z.object({ name: databaseNameSchema, type: z.enum(['mysql', 'postgresql']).default('mysql') }),
      input: f => ({ name: str(f, 'name') ?? '', type: str(f, 'type') || undefined }),
      target: i => i.name,
      run: async ({ ref, input }) => {
        await hosting().createDatabase(ref, input);
        return { message: `Base de datos ${input.name} creada. Ahora añade un usuario para conectarte.`, after: input };
      },
    },
    form,
  );

export const deleteDatabase = (form: FormData) =>
  runHostingAction(
    {
      action: 'webcloud.bd.borrar',
      targetType: 'database',
      schema: z.object({ databaseId: idSchema }),
      input: f => ({ databaseId: str(f, 'databaseId') ?? '' }),
      target: i => String(i.databaseId),
      run: async ({ ref, input }) => {
        await hosting().deleteDatabase(ref, input.databaseId);
        return { message: 'Base de datos borrada.' };
      },
    },
    form,
  );

export const createDatabaseUser = (form: FormData) =>
  runHostingAction(
    {
      action: 'webcloud.bd_usuario.crear',
      targetType: 'database',
      schema: z.object({ databaseId: idSchema, login: databaseLoginSchema, password: z.string() }).superRefine((v, c) => {
        const r = passwordFor(v.login).safeParse(v.password);
        if (!r.success) c.addIssue({ code: 'custom', path: ['password'], message: r.error.issues[0]!.message });
      }),
      input: f => ({ databaseId: str(f, 'databaseId') ?? '', login: str(f, 'login') ?? '', password: str(f, 'password') ?? '' }),
      target: i => `${i.databaseId}:${i.login}`,
      run: async ({ ref, input }) => {
        await hosting().createDatabaseUser(ref, input);
        return { message: `Usuario ${input.login} creado.` };
      },
    },
    form,
  );

export const changeDatabaseUserPassword = (form: FormData) =>
  runHostingAction(
    {
      action: 'webcloud.bd_usuario.contrasena',
      targetType: 'database',
      schema: z.object({ userId: idSchema, password: passwordSchema }),
      input: f => ({ userId: str(f, 'userId') ?? '', password: str(f, 'password') ?? '' }),
      target: i => `usuario:${i.userId}`,
      run: async ({ ref, input }) => {
        await hosting().updateDatabaseUserPassword(ref, input.userId, input.password);
        return { message: 'Contraseña del usuario cambiada. Actualízala en la configuración de tu web.' };
      },
    },
    form,
  );

export const deleteDatabaseUser = (form: FormData) =>
  runHostingAction(
    {
      action: 'webcloud.bd_usuario.borrar',
      targetType: 'database',
      schema: z.object({ userId: idSchema }),
      input: f => ({ userId: str(f, 'userId') ?? '' }),
      target: i => `usuario:${i.userId}`,
      run: async ({ ref, input }) => {
        await hosting().deleteDatabaseUser(ref, input.userId);
        return { message: 'Usuario borrado.' };
      },
    },
    form,
  );

// ─── dominios del alojamiento ───────────────────────────────────────────────

export const createSubdomain = (form: FormData) =>
  runHostingAction(
    {
      action: 'webcloud.subdominio.crear',
      targetType: 'subdomain',
      schema: z.object({ name: subdomainLabelSchema }),
      input: f => ({ name: str(f, 'name') ?? '' }),
      target: (i, ref) => `${i.name}.${ref.domain}`,
      run: async ({ ref, input }) => {
        await hosting().createSubdomain(ref, { name: input.name, documentRoot: `/${input.name}.${ref.domain}` });
        return { message: `Subdominio ${input.name}.${ref.domain} creado. Puede tardar unos minutos en responder.` };
      },
    },
    form,
  );

export const deleteSubdomain = (form: FormData) =>
  runHostingAction(
    {
      action: 'webcloud.subdominio.borrar',
      targetType: 'subdomain',
      schema: z.object({ name: domainNameSchema }),
      input: f => ({ name: str(f, 'name') ?? '' }),
      target: i => i.name,
      run: async ({ ref, input }) => {
        if (!input.name.endsWith(`.${ref.domain.toLowerCase()}`)) throw new ProviderError('subdominio de otro dominio', { provider: 'plesk', action: 'deleteSubdomain', kind: 'not_found' });
        await hosting().deleteSubdomain(ref, input.name);
        return { message: `Subdominio ${input.name} borrado.` };
      },
    },
    form,
  );

export const createSiteAlias = (form: FormData) =>
  runHostingAction(
    {
      action: 'webcloud.alias.crear',
      targetType: 'site-alias',
      schema: z.object({ name: domainNameSchema, mail: checkboxSchema }),
      input: f => ({ name: str(f, 'name') ?? '', mail: str(f, 'mail') }),
      target: i => i.name,
      run: async ({ ref, input }) => {
        if (input.name === ref.domain.toLowerCase() || input.name.endsWith(`.${ref.domain.toLowerCase()}`)) {
          throw new ProviderError('alias = dominio del alojamiento', { provider: 'plesk', action: 'createSiteAlias', kind: 'api_error' });
        }
        await hosting().createSiteAlias(ref, { name: input.name, web: true, mail: input.mail });
        return { message: `Alias ${input.name} añadido. Recuerda apuntar sus DNS a este alojamiento.` };
      },
    },
    form,
  );

export const deleteSiteAlias = (form: FormData) =>
  runHostingAction(
    {
      action: 'webcloud.alias.borrar',
      targetType: 'site-alias',
      schema: z.object({ name: domainNameSchema }),
      input: f => ({ name: str(f, 'name') ?? '' }),
      target: i => i.name,
      run: async ({ ref, input }) => {
        await hosting().deleteSiteAlias(ref, input.name);
        return { message: `Alias ${input.name} quitado.` };
      },
    },
    form,
  );

// ─── apps (WordPress) ───────────────────────────────────────────────────────

export const installWordPress = (form: FormData) =>
  runHostingAction(
    {
      action: 'webcloud.wordpress.instalar',
      targetType: 'wordpress',
      schema: wpInstallSchema,
      input: f => ({ path: str(f, 'path') ?? '', title: str(f, 'title') ?? '', adminUser: str(f, 'adminUser') ?? '', adminEmail: str(f, 'adminEmail') ?? '', adminPassword: str(f, 'adminPassword') ?? '', language: str(f, 'language') || undefined }),
      target: i => i.path,
      run: async ({ ref, input }) => {
        const { id } = await hosting().installWordPress(ref, input);
        return { message: 'WordPress instalado. Ya puedes entrar con el usuario que has elegido.', after: { id, path: input.path, language: input.language } };
      },
    },
    form,
  );

export const updateWordPress = (form: FormData) =>
  runHostingAction(
    {
      action: 'webcloud.wordpress.actualizar',
      targetType: 'wordpress',
      schema: z.object({ instanceId: idSchema }),
      input: f => ({ instanceId: str(f, 'instanceId') ?? '' }),
      target: i => String(i.instanceId),
      run: async ({ ref, input }) => {
        await hosting().updateWordPress(ref, input.instanceId);
        return { message: 'WordPress actualizado.' };
      },
    },
    form,
  );

// ─── copias de seguridad ────────────────────────────────────────────────────

export const createBackup = (form: FormData) =>
  runHostingAction(
    {
      action: 'webcloud.copia.crear',
      targetType: 'backup',
      schema: z.object({}),
      input: () => ({}),
      run: async ({ ref }) => {
        const { id } = await hosting().createBackup(ref);
        return { message: 'Copia en marcha. Aparecerá en la lista cuando termine.', after: { id } };
      },
    },
    form,
  );

// ─── servidor ───────────────────────────────────────────────────────────────

export const updatePhpSettings = (form: FormData) =>
  runHostingAction(
    {
      action: 'webcloud.php.cambiar',
      targetType: 'php',
      schema: phpSettingsSchema,
      input: f => ({ version: str(f, 'version') ?? '', memoryLimit: str(f, 'memoryLimit') ?? '', maxExecutionTime: str(f, 'maxExecutionTime') ?? '', uploadMaxFilesize: str(f, 'uploadMaxFilesize') ?? '', postMaxSize: str(f, 'postMaxSize') ?? '' }),
      run: async ({ ref, input }) => {
        const current = await hosting().getPhpSettings(ref);
        if (!current.available.includes(input.version)) throw new ProviderError('versión de PHP no disponible', { provider: 'plesk', action: 'updatePhpSettings', kind: 'api_error' });
        await hosting().updatePhpSettings(ref, input);
        return { message: 'Ajustes de PHP guardados. Comprueba que tu web funciona bien con ellos.', after: input };
      },
    },
    form,
  );

export const setForceHttps = (form: FormData) =>
  runHostingAction(
    {
      action: 'webcloud.https.forzar',
      targetType: 'hosting',
      schema: z.object({ enabled: checkboxSchema }),
      input: f => ({ enabled: str(f, 'enabled') }),
      run: async ({ ref, input }) => {
        await hosting().setForceHttps(ref, input.enabled);
        return { message: input.enabled ? 'Ahora todas las visitas van por HTTPS.' : 'Ya no se fuerza HTTPS.', after: input };
      },
    },
    form,
  );

// ─── seguridad ──────────────────────────────────────────────────────────────

export const issueLetsEncrypt = (form: FormData) =>
  runHostingAction(
    {
      action: 'webcloud.ssl.emitir',
      targetType: 'ssl',
      schema: z.object({ domains: z.array(domainNameSchema).min(1, 'Elige al menos un dominio.').max(20), includeWww: checkboxSchema, email: emailSchema }),
      input: f => ({ domains: f.getAll('domains').filter((v): v is string => typeof v === 'string'), includeWww: str(f, 'includeWww'), email: str(f, 'email') ?? '' }),
      target: i => i.domains.join(',').slice(0, 120),
      run: async ({ ref, input }) => {
        await hosting().issueLetsEncrypt(ref, input);
        return { message: 'Certificado emitido. En unos minutos tu web se verá con el candado.', after: { domains: input.domains, includeWww: input.includeWww } };
      },
    },
    form,
  );

export const createProtectedDirectory = (form: FormData) =>
  runHostingAction(
    {
      action: 'webcloud.directorio.proteger',
      targetType: 'protected-dir',
      schema: z.object({ path: protectedPathSchema, realm: realmSchema, user: protectedUserSchema, password: z.string() }).superRefine((v, c) => {
        const r = passwordFor(v.user).safeParse(v.password);
        if (!r.success) c.addIssue({ code: 'custom', path: ['password'], message: r.error.issues[0]!.message });
      }),
      input: f => ({ path: str(f, 'path') ?? '', realm: str(f, 'realm') ?? '', user: str(f, 'user') ?? '', password: str(f, 'password') ?? '' }),
      target: i => i.path,
      run: async ({ ref, input }) => {
        await hosting().createProtectedDirectory(ref, input);
        return { message: `La carpeta ${input.path} ahora pide usuario y contraseña.` };
      },
    },
    form,
  );

export const deleteProtectedDirectory = (form: FormData) =>
  runHostingAction(
    {
      action: 'webcloud.directorio.desproteger',
      targetType: 'protected-dir',
      schema: z.object({ path: protectedPathSchema }),
      input: f => ({ path: str(f, 'path') ?? '' }),
      target: i => i.path,
      run: async ({ ref, input }) => {
        await hosting().deleteProtectedDirectory(ref, input.path);
        return { message: `La carpeta ${input.path} ya no pide contraseña.` };
      },
    },
    form,
  );

// ─── contraseña del alojamiento (WHMCS ModuleChangePw) ──────────────────────

export const changeHostingPassword = (form: FormData) =>
  runHostingAction(
    {
      action: 'webcloud.alojamiento.contrasena',
      targetType: 'service',
      schema: z.object({ password: passwordSchema, confirm: z.string() }).refine(v => v.password === v.confirm, { message: 'Las dos contraseñas no coinciden.', path: ['confirm'] }),
      input: f => ({ password: str(f, 'password') ?? '', confirm: str(f, 'confirm') ?? '' }),
      run: async ({ service, input }) => {
        if (service.username && input.password.toLowerCase().includes(service.username.toLowerCase())) {
          throw new ProviderError('contraseña con el usuario', { provider: 'whmcs', action: 'ModuleChangePw', kind: 'api_error' });
        }
        await billing().changeServicePassword(service.serviceId, input.password);
        return { message: 'Contraseña del alojamiento cambiada. Úsala para el FTP principal y el acceso SSH.' };
      },
    },
    form,
  );
