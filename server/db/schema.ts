import { sql } from 'drizzle-orm';
import {
  boolean,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';

/**
 * Esquema del panel de cliente de Cloudin (Supabase Postgres).
 *
 * WHMCS sigue siendo el libro de registro: clientes, servicios, dominios, facturas y tickets viven allí.
 * Aquí solo se guarda lo que WHMCS no puede guardar por nosotros: la cuenta local enlazada a un cliente
 * de WHMCS, las sesiones, el segundo factor, la auditoría, los límites de uso y los carritos.
 *
 * Reglas:
 *  - Nunca se guarda una contraseña del cliente: la valida WHMCS (ValidateLogin).
 *  - Los tokens se guardan como sha256, nunca en claro.
 *  - El secreto TOTP se guarda cifrado (AES-256-GCM con una clave derivada de AUTH_SECRET).
 *  - Nada se borra: las sesiones se revocan, los códigos se marcan como usados.
 */

const createdAt = () => timestamp('created_at', { withTimezone: true }).notNull().defaultNow();
const updatedAt = () => timestamp('updated_at', { withTimezone: true }).notNull().defaultNow();

/** De dónde sale el cliente: el WHMCS real o el simulado (modo demo). Nunca se mezclan. */
export const accountSource = pgEnum('account_source', ['whmcs', 'mock']);
export const accountRole = pgEnum('account_role', ['customer', 'staff']);

export const accounts = pgTable(
  'accounts',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    source: accountSource('source').notNull().default('whmcs'),
    /** Id de cliente de WHMCS: el único dato que da acceso a algo. */
    whmcsClientId: integer('whmcs_client_id').notNull(),
    /** Id de usuario de WHMCS 8 (los usuarios pueden tener acceso a varios clientes). */
    whmcsUserId: integer('whmcs_user_id'),
    /** Email en minúsculas, tal como se valida en WHMCS. */
    email: text('email').notNull(),
    displayName: text('display_name'),
    role: accountRole('role').notNull().default('customer'),
    /** Secreto TOTP cifrado (`v1:iv:tag:data` en base64url). Null = 2FA desactivado. */
    totpSecretEnc: text('totp_secret_enc'),
    totpEnabledAt: timestamp('totp_enabled_at', { withTimezone: true }),
    /** Preferencias de interfaz (idioma, avisos…), sin datos sensibles. */
    preferences: jsonb('preferences').$type<Record<string, unknown>>().notNull().default({}),
    lastLoginAt: timestamp('last_login_at', { withTimezone: true }),
    disabledAt: timestamp('disabled_at', { withTimezone: true }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  t => [
    uniqueIndex('accounts_source_client_uq').on(t.source, t.whmcsClientId),
    uniqueIndex('accounts_source_email_uq').on(t.source, t.email),
  ],
);

export const sessions = pgTable(
  'sessions',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    accountId: uuid('account_id').notNull().references(() => accounts.id),
    /** sha256 del token de la cookie. */
    tokenHash: text('token_hash').notNull(),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    revokedAt: timestamp('revoked_at', { withTimezone: true }),
    /** Cuándo pasó el segundo factor (null si la cuenta no lo tiene o aún no lo ha pasado). */
    mfaVerifiedAt: timestamp('mfa_verified_at', { withTimezone: true }),
    /** Última vez que el cliente confirmó su identidad (acciones sensibles). */
    reauthAt: timestamp('reauth_at', { withTimezone: true }),
    lastSeenAt: timestamp('last_seen_at', { withTimezone: true }).notNull().defaultNow(),
    ip: text('ip'),
    userAgent: text('user_agent'),
    createdAt: createdAt(),
  },
  t => [uniqueIndex('sessions_token_uq').on(t.tokenHash), index('sessions_account_idx').on(t.accountId)],
);

export const recoveryCodes = pgTable(
  'recovery_codes',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    accountId: uuid('account_id').notNull().references(() => accounts.id),
    codeHash: text('code_hash').notNull(),
    usedAt: timestamp('used_at', { withTimezone: true }),
    createdAt: createdAt(),
  },
  t => [index('recovery_codes_account_idx').on(t.accountId)],
);

/**
 * Tokens de un solo uso (restablecer contraseña, verificar email, confirmar una acción por email).
 * Hoy la contraseña la restablece WHMCS (ResetPassword); la tabla queda lista para flujos propios.
 */
export const oneTimeTokens = pgTable(
  'one_time_tokens',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    purpose: text('purpose').notNull(),
    accountId: uuid('account_id').references(() => accounts.id),
    email: text('email'),
    tokenHash: text('token_hash').notNull(),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    usedAt: timestamp('used_at', { withTimezone: true }),
    createdAt: createdAt(),
  },
  t => [uniqueIndex('one_time_tokens_hash_uq').on(t.tokenHash)],
);

/**
 * Registro de auditoría: quién, qué, sobre qué, antes y después, desde dónde y con qué resultado.
 * `before`/`after` nunca llevan contraseñas, códigos EPP ni tokens (se filtran con `redactSecrets`).
 */
export const auditLog = pgTable(
  'audit_log',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    accountId: uuid('account_id').references(() => accounts.id),
    whmcsClientId: integer('whmcs_client_id'),
    /** p. ej. `auth.login`, `domain.nameservers.update`, `hosting.mailbox.delete`. */
    action: text('action').notNull(),
    /** `service` | `domain` | `ticket` | `invoice` | `contact` | `paymethod` | `account` | … */
    targetType: text('target_type'),
    targetId: text('target_id'),
    result: text('result').notNull(),
    before: jsonb('before').$type<unknown>(),
    after: jsonb('after').$type<unknown>(),
    detail: text('detail'),
    ip: text('ip'),
    userAgent: text('user_agent'),
    createdAt: createdAt(),
  },
  t => [
    index('audit_log_account_idx').on(t.accountId, t.createdAt),
    index('audit_log_client_idx').on(t.whmcsClientId, t.createdAt),
  ],
);

/** Límites de uso en ventana fija, compartidos por todas las instancias (Vercel tiene varias). */
export const rateLimits = pgTable('rate_limits', {
  key: text('key').primaryKey(),
  count: integer('count').notNull().default(0),
  resetAt: timestamp('reset_at', { withTimezone: true }).notNull(),
});

export const checkoutStatus = pgEnum('checkout_status', ['open', 'submitted', 'paid', 'abandoned', 'failed']);

/** Línea de carrito: producto de WHMCS, dominio (registro/transferencia) o complemento. */
export type CartItem =
  | {
      kind: 'product';
      pid: number;
      billingCycle: string;
      domain?: string;
      configOptions?: Record<string, string | number>;
      quantity?: number;
    }
  | { kind: 'domain'; action: 'register' | 'transfer'; domain: string; years: number; idProtection?: boolean }
  | { kind: 'addon'; addonId: number; serviceId?: number; billingCycle: string };

/**
 * Carrito y proceso de compra (producto → configuración → cuenta → revisión y pago → confirmación).
 * Un visitante anónimo tiene carrito por cookie (`tokenHash`); al entrar o crear cuenta se le asigna.
 */
export const checkoutSessions = pgTable(
  'checkout_sessions',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tokenHash: text('token_hash').notNull(),
    accountId: uuid('account_id').references(() => accounts.id),
    status: checkoutStatus('status').notNull().default('open'),
    step: text('step').notNull().default('producto'),
    items: jsonb('items').$type<CartItem[]>().notNull().default(sql`'[]'::jsonb`),
    promoCode: text('promo_code'),
    currency: text('currency').notNull().default('EUR'),
    paymentMethod: text('payment_method'),
    /** Totales calculados por WHMCS en la revisión (en céntimos), para mostrar sin recalcular. */
    quote: jsonb('quote').$type<{ subtotalCents: number; taxCents: number; totalCents: number } | null>(),
    whmcsOrderId: integer('whmcs_order_id'),
    whmcsInvoiceId: integer('whmcs_invoice_id'),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  t => [uniqueIndex('checkout_sessions_token_uq').on(t.tokenHash), index('checkout_sessions_account_idx').on(t.accountId)],
);

/**
 * Idempotencia de acciones que no deben repetirse (pedir un código EPP, abrir un ticket, pagar).
 * La clave la genera el formulario; si llega dos veces, se devuelve el primer resultado.
 */
export const idempotencyKeys = pgTable('idempotency_keys', {
  key: text('key').primaryKey(),
  accountId: uuid('account_id').references(() => accounts.id),
  action: text('action').notNull(),
  response: jsonb('response').$type<unknown>(),
  createdAt: createdAt(),
});

/** Avisos del panel al cliente (p. ej. «tu solicitud está en revisión»). */
export const notices = pgTable(
  'notices',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    accountId: uuid('account_id').notNull().references(() => accounts.id),
    kind: text('kind').notNull(),
    title: text('title').notNull(),
    body: text('body'),
    href: text('href'),
    readAt: timestamp('read_at', { withTimezone: true }),
    dismissed: boolean('dismissed').notNull().default(false),
    createdAt: createdAt(),
  },
  t => [index('notices_account_idx').on(t.accountId, t.createdAt)],
);
