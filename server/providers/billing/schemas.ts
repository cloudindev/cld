import { z } from 'zod';

/**
 * Esquemas zod de las respuestas de WHMCS 8.x que usa el panel (copiados y ampliados de OLA,
 * packages/whmcs/src/types.ts).
 *
 * WHMCS es PHP con una capa JSON, así que estos esquemas absorben sus rarezas:
 *  1. Los números llegan como texto (`"12"`, `"12.10"`, a veces `""`).
 *  2. El dinero llega como decimal en texto; aquí se pasa a céntimos enteros.
 *  3. Las listas vienen envueltas dos veces (`{ invoices: { invoice: [...] } }`) y, con una sola fila,
 *     WHMCS manda un objeto en vez de un array.
 *  4. Una lista VACÍA es `""` o `{}`, nunca `[]`.
 *  5. Algunos importes de `stats` vienen formateados en español (`1.234,56€`).
 *
 * Los objetos de zod descartan las claves que no declaran: por eso la contraseña de los servicios
 * (`password`) y el hash de `ValidateLogin` (`passwordhash`) no pasan nunca de aquí. Además
 * `stripSecrets` los quita antes de validar, por si alguien añade un `.passthrough()`.
 */

// ─── escalares ───────────────────────────────────────────────────────────────

export const whmcsInt = z.preprocess(value => {
  if (typeof value === 'number') return Math.trunc(value);
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (trimmed === '') return value;
    const parsed = Number(trimmed);
    return Number.isFinite(parsed) ? Math.trunc(parsed) : value;
  }
  return value;
}, z.number().int());

export const whmcsOptionalInt = z.preprocess(value => {
  if (value === undefined || value === null) return null;
  if (typeof value === 'string' && value.trim() === '') return null;
  return value;
}, z.union([whmcsInt, z.null()]));

/** `"12.10"` → `1210`. */
export const whmcsCents = z.preprocess(value => {
  if (typeof value === 'number') return Math.round(value * 100);
  if (typeof value === 'string') {
    const trimmed = value.trim().replace(/,/g, '');
    if (trimmed === '') return 0;
    const parsed = Number(trimmed);
    return Number.isFinite(parsed) ? Math.round(parsed * 100) : value;
  }
  if (value === undefined || value === null) return 0;
  return value;
}, z.number().int());

/** `"0000-00-00"` / `""` → null. */
export const whmcsDate = z.preprocess(value => {
  if (value === undefined || value === null) return null;
  if (typeof value !== 'string') return value;
  const trimmed = value.trim();
  if (trimmed === '' || trimmed.startsWith('0000-00-00')) return null;
  return trimmed;
}, z.union([z.string(), z.null()]));

export const whmcsBoolean = z.preprocess(value => {
  if (typeof value === 'boolean') return value;
  if (typeof value === 'number') return value !== 0;
  if (value === undefined || value === null) return false;
  if (typeof value === 'string') {
    const trimmed = value.trim().toLowerCase();
    if (['1', 'true', 'on', 'yes'].includes(trimmed)) return true;
    if (['', '0', 'false', 'off', 'no'].includes(trimmed)) return false;
  }
  return value;
}, z.boolean());

export const optionalText = z.preprocess(value => {
  if (value === undefined || value === null) return null;
  if (typeof value === 'number') return String(value);
  if (typeof value === 'string' && value.trim() === '') return null;
  return value;
}, z.union([z.string(), z.null()]));

export const text = z.preprocess(value => {
  if (value === undefined || value === null) return '';
  if (typeof value === 'number') return String(value);
  return value;
}, z.string());

/**
 * Importe formateado por WHMCS (`stats`): `"1.234,56€"`, `"€1,234.56 EUR"`, `"0,00€"` → céntimos.
 * El separador decimal es el último `,` o `.` seguido de 1 o 2 cifras al final.
 */
export function parseFormattedMoney(value: unknown): number {
  if (typeof value === 'number') return Math.round(value * 100);
  if (typeof value !== 'string') return 0;
  const negative = /-/.test(value);
  const digits = value.replace(/[^0-9.,]/g, '');
  if (digits === '') return 0;
  const match = /^(.*?)[.,](\d{1,2})$/.exec(digits);
  const whole = (match ? match[1]! : digits).replace(/[.,]/g, '');
  const fraction = match ? match[2]!.padEnd(2, '0') : '00';
  const cents = Number(whole || '0') * 100 + Number(fraction);
  return negative ? -cents : cents;
}

export const formattedCents = z.preprocess(value => parseFormattedMoney(value), z.number().int());

// ─── envoltorio y listas ─────────────────────────────────────────────────────

export const whmcsEnvelopeSchema = z.object({
  result: z.enum(['success', 'error']),
  message: z.string().optional(),
});

export const ackSchema = z.object({ result: z.enum(['success', 'error']) });

/**
 * `{ row: [a, b] }` → `[a, b]`; `{ row: a }` → `[a]`; `{}` / `""` / ausente → `[]`; `[a]` → `[a]`.
 */
export function whmcsList<TRow extends z.ZodTypeAny>(rowKey: string, row: TRow): z.ZodType<z.output<TRow>[], z.ZodTypeDef, unknown> {
  return z.preprocess(value => {
    if (value === undefined || value === null || value === '') return [];
    if (Array.isArray(value)) return value;
    if (typeof value === 'object') {
      const inner = (value as Record<string, unknown>)[rowKey];
      if (inner === undefined || inner === null || inner === '') return [];
      return Array.isArray(inner) ? inner : [inner];
    }
    return value;
  }, z.array(row)) as z.ZodType<z.output<TRow>[], z.ZodTypeDef, unknown>;
}

// ─── secretos ────────────────────────────────────────────────────────────────

/** Claves que nunca salen del adaptador, estén donde estén en la respuesta. */
const SECRET_KEY = /^(password|password2|passwordhash|pass|pw|secret|access_token|token|eppcode|epp|authcode|auth_code|cardnum|cardnumber|cvv|cccvv|bankacct|bank_acct|iban|card_number)$/i;

/**
 * Elimina, en profundidad, toda clave con nombre de secreto. `GetClientsProducts` devuelve la contraseña
 * de cada servicio en claro: se quita aquí, antes incluso de validar la respuesta.
 */
export function stripSecrets<T>(value: T, keep: readonly string[] = []): T {
  if (Array.isArray(value)) return value.map(item => stripSecrets(item, keep)) as T;
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [key, inner] of Object.entries(value as Record<string, unknown>)) {
      if (SECRET_KEY.test(key) && !keep.includes(key)) continue;
      out[key] = stripSecrets(inner, keep);
    }
    return out as T;
  }
  return value;
}

// ─── acceso ──────────────────────────────────────────────────────────────────

export const validateLoginSchema = z.object({
  userid: whmcsInt,
  twoFactorEnabled: whmcsBoolean.optional().default(false),
});

export const getUsersSchema = z.object({
  totalresults: whmcsOptionalInt.optional().default(null),
  users: whmcsList(
    'user',
    z.object({
      id: whmcsInt,
      email: text,
      clients: whmcsList('client', z.object({ id: whmcsInt, isOwner: whmcsBoolean.optional().default(false) }))
        .optional()
        .default([]),
    }),
  )
    .optional()
    .default([]),
});

export const createSsoTokenSchema = z.object({ access_token: z.string(), redirect_url: z.string() });

// ─── clientes ────────────────────────────────────────────────────────────────

export const clientRowSchema = z.object({ id: whmcsInt, email: text, status: optionalText.optional().default(null) });

export const getClientsSchema = z.object({
  totalresults: whmcsOptionalInt.optional().default(null),
  clients: whmcsList('client', clientRowSchema).optional().default([]),
});

export const addClientSchema = z.object({
  clientid: whmcsInt,
  owner_id: whmcsOptionalInt.optional().default(null),
  owner_user_id: whmcsOptionalInt.optional().default(null),
});

const clientDetailFields = {
  id: whmcsInt,
  firstname: text,
  lastname: text,
  companyname: optionalText.optional().default(null),
  email: text,
  address1: text,
  address2: optionalText.optional().default(null),
  city: text,
  state: text,
  postcode: text,
  countrycode: optionalText.optional().default(null),
  country: optionalText.optional().default(null),
  phonenumber: optionalText.optional().default(null),
  tax_id: optionalText.optional().default(null),
  status: text,
  currency_code: optionalText.optional().default(null),
  language: optionalText.optional().default(null),
  credit: whmcsCents.optional().default(0),
  defaultgateway: optionalText.optional().default(null),
  datecreated: whmcsDate.optional().default(null),
  emailoptout: whmcsBoolean.optional().default(false),
};

export const getClientDetailsSchema = z.object({
  client: z.object(clientDetailFields),
  stats: z
    .object({
      numunpaidinvoices: whmcsInt.optional().default(0),
      unpaidinvoicesamount: formattedCents.optional().default(0),
      numoverdueinvoices: whmcsInt.optional().default(0),
      overdueinvoicesbalance: formattedCents.optional().default(0),
      productsnumactive: whmcsInt.optional().default(0),
      numactivedomains: whmcsInt.optional().default(0),
      numactivetickets: whmcsInt.optional().default(0),
    })
    .optional(),
});

export const contactRowSchema = z.object({
  id: whmcsInt,
  userid: whmcsInt,
  firstname: text,
  lastname: text,
  companyname: optionalText.optional().default(null),
  email: text,
  address1: text,
  address2: optionalText.optional().default(null),
  city: text,
  state: text,
  postcode: text,
  country: text,
  phonenumber: optionalText.optional().default(null),
  tax_id: optionalText.optional().default(null),
  generalemails: whmcsBoolean.optional().default(false),
  invoiceemails: whmcsBoolean.optional().default(false),
  domainemails: whmcsBoolean.optional().default(false),
  productemails: whmcsBoolean.optional().default(false),
  supportemails: whmcsBoolean.optional().default(false),
});

export const getContactsSchema = z.object({ contacts: whmcsList('contact', contactRowSchema).optional().default([]) });
export const addContactSchema = z.object({ contactid: whmcsInt });

// ─── facturas ────────────────────────────────────────────────────────────────

const invoiceMoney = {
  subtotal: whmcsCents.optional().default(0),
  credit: whmcsCents.optional().default(0),
  tax: whmcsCents.optional().default(0),
  tax2: whmcsCents.optional().default(0),
  total: whmcsCents.optional().default(0),
};

/** Fila de `GetInvoices`: la clave es `id` (en `GetInvoice` es `invoiceid`) y no trae `balance`. */
export const invoiceRowSchema = z.object({
  id: whmcsInt,
  invoicenum: optionalText.optional().default(null),
  userid: whmcsInt,
  date: whmcsDate.optional().default(null),
  duedate: whmcsDate.optional().default(null),
  datepaid: whmcsDate.optional().default(null),
  status: text,
  paymentmethod: optionalText.optional().default(null),
  currencycode: optionalText.optional().default(null),
  ...invoiceMoney,
});

export const getInvoicesSchema = z.object({
  totalresults: whmcsOptionalInt.optional().default(null),
  invoices: whmcsList('invoice', invoiceRowSchema).optional().default([]),
});

export const getInvoiceSchema = z.object({
  invoiceid: whmcsInt,
  invoicenum: optionalText.optional().default(null),
  userid: whmcsInt,
  date: whmcsDate.optional().default(null),
  duedate: whmcsDate.optional().default(null),
  datepaid: whmcsDate.optional().default(null),
  status: text,
  paymentmethod: optionalText.optional().default(null),
  notes: optionalText.optional().default(null),
  currencycode: optionalText.optional().default(null),
  balance: whmcsCents.optional().default(0),
  ...invoiceMoney,
  items: whmcsList(
    'item',
    z.object({
      id: whmcsOptionalInt.optional().default(null),
      type: optionalText.optional().default(null),
      relid: whmcsOptionalInt.optional().default(null),
      description: text,
      amount: whmcsCents.optional().default(0),
      taxed: whmcsBoolean.optional().default(false),
    }),
  )
    .optional()
    .default([]),
  transactions: whmcsList(
    'transaction',
    z.object({
      transid: text,
      date: whmcsDate.optional().default(null),
      gateway: optionalText.optional().default(null),
      amountin: whmcsCents.optional().default(0),
    }),
  )
    .optional()
    .default([]),
});

export const getCreditsSchema = z.object({
  credits: whmcsList(
    'credit',
    z.object({
      id: whmcsInt,
      date: whmcsDate.optional().default(null),
      description: text,
      amount: whmcsCents.optional().default(0),
      relid: whmcsOptionalInt.optional().default(null),
    }),
  )
    .optional()
    .default([]),
});

export const getTransactionsSchema = z.object({
  transactions: whmcsList(
    'transaction',
    z.object({
      id: whmcsInt,
      invoiceid: whmcsOptionalInt.optional().default(null),
      date: whmcsDate.optional().default(null),
      gateway: optionalText.optional().default(null),
      description: text,
      amountin: whmcsCents.optional().default(0),
      amountout: whmcsCents.optional().default(0),
      fees: whmcsCents.optional().default(0),
    }),
  )
    .optional()
    .default([]),
});

// ─── formas de pago ──────────────────────────────────────────────────────────

export const getPayMethodsSchema = z.object({
  paymethods: whmcsList(
    'paymethod',
    z.object({
      id: whmcsInt,
      type: text,
      description: text,
      gateway_name: optionalText.optional().default(null),
      card_last_four: optionalText.optional().default(null),
      expiry_date: optionalText.optional().default(null),
      card_type: optionalText.optional().default(null),
      account_type: optionalText.optional().default(null),
      bank_name: optionalText.optional().default(null),
      remote_token: z.unknown().optional(),
      last_updated: optionalText.optional().default(null),
      is_default: whmcsBoolean.optional(),
    }),
  )
    .optional()
    .default([]),
});

export const addPayMethodSchema = z.object({ paymethodid: whmcsInt });

export const getPaymentMethodsSchema = z.object({
  paymentmethods: whmcsList('paymentmethod', z.object({ module: text, displayname: text })).optional().default([]),
});

// ─── catálogo y pedidos ──────────────────────────────────────────────────────

export const productSchema = z.object({
  pid: whmcsInt,
  gid: whmcsInt,
  type: text,
  name: text,
  description: text.optional().default(''),
  module: optionalText.optional().default(null),
  paytype: text.optional().default(''),
  pricing: z.record(z.record(z.unknown())).optional().or(z.array(z.unknown())).optional(),
});

export const getProductsSchema = z.object({ products: whmcsList('product', productSchema).optional().default([]) });

export const orderRowSchema = z.object({
  id: whmcsInt,
  ordernum: optionalText.optional().default(null),
  userid: whmcsInt,
  date: whmcsDate.optional().default(null),
  amount: whmcsCents.optional().default(0),
  paymentmethod: optionalText.optional().default(null),
  paymentstatus: optionalText.optional().default(null),
  status: text,
  invoiceid: whmcsOptionalInt.optional().default(null),
  lineitems: whmcsList(
    'lineitem',
    z.object({
      type: text,
      relid: whmcsOptionalInt.optional().default(null),
      product: text,
      domain: optionalText.optional().default(null),
      billingcycle: optionalText.optional().default(null),
      amount: formattedCents.optional().default(0),
      status: optionalText.optional().default(null),
    }),
  )
    .optional()
    .default([]),
});

export const getOrdersSchema = z.object({
  totalresults: whmcsOptionalInt.optional().default(null),
  orders: whmcsList('order', orderRowSchema).optional().default([]),
});

export const addOrderSchema = z.object({
  orderid: whmcsInt,
  invoiceid: whmcsOptionalInt.optional().default(null),
  serviceids: optionalText.optional().default(null),
  domainids: optionalText.optional().default(null),
});

export const tldPricingSchema = z.object({
  currency: z.object({ code: text }).partial().optional(),
  pricing: z
    .record(
      z.object({
        register: z.record(z.unknown()).optional().or(z.array(z.unknown())),
        transfer: z.record(z.unknown()).optional().or(z.array(z.unknown())),
        renew: z.record(z.unknown()).optional().or(z.array(z.unknown())),
      }).partial(),
    )
    .optional()
    .default({}),
});

// ─── servicios ───────────────────────────────────────────────────────────────

const nameValueList = (rowKey: string, nameKey: string) =>
  whmcsList(rowKey, z.object({ [nameKey]: text, value: text }).passthrough()).optional().default([]);

export const serviceRowSchema = z.object({
  id: whmcsInt,
  clientid: whmcsInt,
  orderid: whmcsOptionalInt.optional().default(null),
  pid: whmcsInt,
  name: text,
  groupname: text,
  domain: optionalText.optional().default(null),
  dedicatedip: optionalText.optional().default(null),
  assignedips: optionalText.optional().default(null),
  serverid: whmcsOptionalInt.optional().default(null),
  servername: optionalText.optional().default(null),
  serverip: optionalText.optional().default(null),
  serverhostname: optionalText.optional().default(null),
  suspensionreason: optionalText.optional().default(null),
  firstpaymentamount: whmcsCents.optional().default(0),
  recurringamount: whmcsCents.optional().default(0),
  paymentmethod: optionalText.optional().default(null),
  paymentmethodname: optionalText.optional().default(null),
  billingcycle: optionalText.optional().default(null),
  nextduedate: whmcsDate.optional().default(null),
  regdate: whmcsDate.optional().default(null),
  status: text,
  username: optionalText.optional().default(null),
  diskusage: whmcsOptionalInt.optional().default(null),
  disklimit: whmcsOptionalInt.optional().default(null),
  bwusage: whmcsOptionalInt.optional().default(null),
  bwlimit: whmcsOptionalInt.optional().default(null),
  lastupdate: whmcsDate.optional().default(null),
  customfields: nameValueList('customfield', 'name'),
  configoptions: nameValueList('configoption', 'option'),
});

export const getClientsProductsSchema = z.object({
  totalresults: whmcsOptionalInt.optional().default(null),
  products: whmcsList('product', serviceRowSchema).optional().default([]),
});

export const getClientsAddonsSchema = z.object({
  addons: whmcsList(
    'addon',
    z.object({
      id: whmcsInt,
      serviceid: whmcsInt,
      name: text,
      status: text,
      nextduedate: whmcsDate.optional().default(null),
      billingcycle: optionalText.optional().default(null),
      recurringamount: whmcsCents.optional().default(0),
    }),
  )
    .optional()
    .default([]),
});

export const upgradeQuoteSchema = z.object({
  price: whmcsCents.optional().default(0),
  newrecurringamount: z.preprocess(v => (v === undefined || v === '' ? null : v), z.union([whmcsCents, z.null()])).optional().default(null),
  daysuntilrenewal: whmcsOptionalInt.optional().default(null),
  newproductname: optionalText.optional().default(null),
  originalvalue: optionalText.optional().default(null),
  newvalue: optionalText.optional().default(null),
});

export const upgradeResultSchema = z.object({
  orderid: whmcsInt,
  invoiceid: whmcsOptionalInt.optional().default(null),
});

// ─── soporte ─────────────────────────────────────────────────────────────────

export const getDepartmentsSchema = z.object({
  departments: whmcsList('department', z.object({ id: whmcsInt, name: text })).optional().default([]),
});

const ticketRowFields = {
  id: whmcsInt,
  tid: text,
  userid: whmcsInt,
  deptid: whmcsInt,
  deptname: optionalText.optional().default(null),
  subject: text,
  status: text,
  priority: text,
  date: whmcsDate.optional().default(null),
  lastreply: whmcsDate.optional().default(null),
  service: optionalText.optional().default(null),
};

export const getTicketsSchema = z.object({
  totalresults: whmcsOptionalInt.optional().default(null),
  tickets: whmcsList('ticket', z.object(ticketRowFields)).optional().default([]),
});

export const getTicketSchema = z.object({
  ticketid: whmcsInt,
  tid: text,
  userid: whmcsInt,
  deptid: whmcsInt,
  deptname: optionalText.optional().default(null),
  subject: text,
  status: text,
  priority: text,
  date: whmcsDate.optional().default(null),
  lastreply: whmcsDate.optional().default(null),
  service: optionalText.optional().default(null),
  replies: whmcsList(
    'reply',
    z.object({
      replyid: whmcsInt.optional().default(0),
      userid: whmcsOptionalInt.optional().default(null),
      name: text,
      date: whmcsDate.optional().default(null),
      message: text,
      admin: optionalText.optional().default(null),
      attachments: z
        .preprocess(
          value => (Array.isArray(value) ? value : value && typeof value === 'object' ? Object.values(value) : []),
          z.array(z.object({ index: whmcsInt, filename: text })),
        )
        .optional()
        .default([]),
    }),
  )
    .optional()
    .default([]),
});

export const openTicketSchema = z.object({ id: whmcsInt, tid: text });

export const getTicketAttachmentSchema = z.object({ filename: text, data: text });

// ─── dominios ────────────────────────────────────────────────────────────────

export const domainRowSchema = z.object({
  id: whmcsInt,
  userid: whmcsInt,
  domainname: text,
  status: text,
  regdate: whmcsDate.optional().default(null),
  expirydate: whmcsDate.optional().default(null),
  nextduedate: whmcsDate.optional().default(null),
  recurringamount: whmcsCents.optional().default(0),
  regperiod: whmcsOptionalInt.optional().default(null),
  regtype: optionalText.optional().default(null),
  registrar: optionalText.optional().default(null),
  donotrenew: whmcsBoolean.optional().default(false),
  dnsmanagement: whmcsBoolean.optional().default(false),
  emailforwarding: whmcsBoolean.optional().default(false),
  idprotection: whmcsBoolean.optional().default(false),
  paymentmethod: optionalText.optional().default(null),
  nameservers: z.unknown().optional(),
});

export const getClientsDomainsSchema = z.object({
  totalresults: whmcsOptionalInt.optional().default(null),
  domains: whmcsList('domain', domainRowSchema).optional().default([]),
});

export const domainWhoisSchema = z.object({ status: text });

export const nameserversSchema = z.object({
  ns1: optionalText.optional().default(null),
  ns2: optionalText.optional().default(null),
  ns3: optionalText.optional().default(null),
  ns4: optionalText.optional().default(null),
  ns5: optionalText.optional().default(null),
});

export const lockingSchema = z.object({ lockstatus: optionalText.optional().default(null) });

export const eppSchema = z.object({ eppcode: optionalText.optional().default(null) });

export const domainRenewSchema = z.object({ invoiceid: whmcsOptionalInt.optional().default(null) }).passthrough();

export const whoisInfoSchema = z.object({ status: z.unknown().optional() }).passthrough();
