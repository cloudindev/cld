import type { z } from 'zod';
import { ProviderError, isProviderError, writesDisabled } from '../errors';
import { encodePhpArrayParam } from './php-serialize';
import * as S from './schemas';
import type {
  Billing,
  BillingCycle,
  CatalogProduct,
  ClientDetails,
  Contact,
  ContactInput,
  CreditEntry,
  Domain,
  DomainAvailability,
  DomainContactRole,
  DomainWhoisContact,
  DomainWhoisInfo,
  InvoiceDetail,
  InvoicePaymentRecord,
  InvoiceSummary,
  ListInvoicesFilter,
  NewClientInput,
  NewOrderInput,
  NewOrderResult,
  NewPayMethodInput,
  OpenTicketInput,
  Order,
  PayMethod,
  PaymentGateway,
  ProductPricing,
  Service,
  ServiceAddon,
  SsoDestination,
  SupportDepartment,
  TicketAttachment,
  TicketAttachmentUpload,
  TicketCounts,
  TicketDetail,
  TicketReplyInput,
  TicketSummary,
  TldPrice,
  Transaction,
  UpdateClientInput,
  UpgradeInput,
  UpgradeQuote,
  UserClientLink,
  ValidatedLogin,
} from './types';
import type { RecordInvoicePaymentInput } from './types';

/**
 * Adaptador HTTP de WHMCS 8.x (`includes/api.php`). Basado en el de OLA (packages/whmcs/src/http-client.ts).
 *
 * Transporte:
 *  - Todo es POST `application/x-www-form-urlencoded` con `identifier`, `secret`, `action` y
 *    `responsetype=json`. WHMCS rechaza credenciales en la query string.
 *  - WHMCS solo admite IPs en lista blanca y Vercel no tiene IP fija. Con `proxyUrl` se envía el MISMO
 *    cuerpo al reenviador con la URL real en `X-Target-Url`; el token del reenviador va en la cabecera
 *    `X-Ola-Token` y también en el campo `ola_proxy_token` del cuerpo (Plesk quita las cabeceras con
 *    «Proxy» y algunos frontales quitan cabeceras propias; el reenviador borra el campo antes de
 *    reenviar). Ver docs/panel/decisions.md (2026-12-19) y docs/decisions.md de OLA (2026-11-07).
 *  - Las lecturas se reintentan ante 5xx, red o tiempo agotado. Las escrituras que pueden haberse
 *    aplicado (AddOrder, pagos, tickets) NO se reintentan nunca.
 *  - Los registros llevan acción, resultado, duración e id de correlación. Nunca credenciales ni
 *    datos del cliente.
 */

const DEFAULT_TIMEOUT_MS = 20_000;
const DEFAULT_MAX_RETRIES = 2;
const DEFAULT_BACKOFF_MS = 250;
const PAGE_SIZE = 100;
const MAX_PAGES = 20;
export const PROXY_TOKEN_FIELD = 'ola_proxy_token';

export interface BillingLogFields {
  action: string;
  status: 'success' | 'error' | 'retry' | 'skipped';
  durationMs: number;
  correlationId: string;
  httpStatus?: number;
  attempt?: number;
  kind?: string;
}

export interface BillingLogger {
  info(fields: BillingLogFields): void;
  warn(fields: BillingLogFields): void;
  error(fields: BillingLogFields): void;
}

export interface HttpBillingOptions {
  apiUrl: string;
  identifier: string;
  secret: string;
  proxyUrl?: string;
  proxyToken?: string;
  writeEnabled: boolean;
  /** Permite solo las escrituras de tickets (TICKET_WRITE_ACTIONS) aunque `writeEnabled` sea false. */
  ticketWritesEnabled?: boolean;
  /** URL del área de cliente de WHMCS, para normalizar las URLs de SSO. */
  clientAreaUrl?: string;
  fetchImpl?: typeof fetch;
  logger?: BillingLogger;
  timeoutMs?: number;
  maxRetries?: number;
  sleepImpl?: (ms: number) => Promise<void>;
}

type FormValue = string | number | boolean | undefined | null;
type Fields = Record<string, FormValue>;

interface RequestOptions {
  retry: boolean;
  /** Claves «secretas» que esta acción sí necesita (p. ej. `eppcode` en DomainRequestEPP). */
  keepSecrets?: readonly string[];
}

/** Las únicas escrituras que permite WHMCS_TICKETS_WRITE_ENABLED (cerrar = UpdateTicket con status Closed). */
const TICKET_WRITE_ACTIONS: ReadonlySet<string> = new Set(['OpenTicket', 'AddTicketReply', 'UpdateTicket']);

export class HttpBilling implements Billing {
  readonly source = 'whmcs' as const;
  readonly writeEnabled: boolean;
  readonly ticketWritesEnabled: boolean;
  private readonly o: Required<Pick<HttpBillingOptions, 'apiUrl' | 'identifier' | 'secret' | 'timeoutMs' | 'maxRetries'>> &
    HttpBillingOptions;
  private readonly fetchImpl: typeof fetch;
  private readonly sleep: (ms: number) => Promise<void>;

  constructor(options: HttpBillingOptions) {
    this.writeEnabled = options.writeEnabled;
    this.ticketWritesEnabled = options.writeEnabled || options.ticketWritesEnabled === true;
    this.o = { timeoutMs: DEFAULT_TIMEOUT_MS, maxRetries: DEFAULT_MAX_RETRIES, ...options };
    this.fetchImpl = options.fetchImpl ?? globalThis.fetch.bind(globalThis);
    this.sleep = options.sleepImpl ?? (ms => new Promise(resolve => setTimeout(resolve, ms)));
  }

  // ── acceso ────────────────────────────────────────────────────────────────

  async validateLogin(email: string, password: string): Promise<ValidatedLogin | null> {
    try {
      const r = await this.request('ValidateLogin', { email, password2: password }, S.validateLoginSchema, { retry: true });
      return { userId: r.userid, twoFactorEnabled: r.twoFactorEnabled };
    } catch (error) {
      // «Email or Password Invalid» es un error de negocio: credenciales incorrectas, no una avería.
      if (isProviderError(error) && error.kind === 'api_error') return null;
      throw error;
    }
  }

  async clientsForUser(input: { userId: number; email: string }): Promise<UserClientLink[]> {
    try {
      const r = await this.request('GetUsers', { search: input.email, limitnum: 25 }, S.getUsersSchema, { retry: true });
      const user = r.users.find(u => u.id === input.userId);
      if (user && user.clients.length > 0) {
        return [...user.clients].sort((a, b) => Number(b.isOwner) - Number(a.isOwner)).map(c => ({ clientId: c.id, isOwner: c.isOwner }));
      }
    } catch (error) {
      // Sin permiso GetUsers se sigue con GetClients (email del propietario = email del usuario).
      if (!(isProviderError(error) && error.kind === 'permission_denied')) throw error;
    }
    const clientId = await this.findClientIdByEmail(input.email);
    return clientId === null ? [] : [{ clientId, isOwner: true }];
  }

  async sendPasswordReset(email: string): Promise<void> {
    this.assertWrite('ResetPassword');
    await this.request('ResetPassword', { email }, S.ackSchema, { retry: false });
  }

  async createSsoToken(input: {
    clientId: number;
    userId?: number;
    destination: SsoDestination;
    serviceId?: number;
    domainId?: number;
    redirectPath?: string;
  }): Promise<{ redirectUrl: string }> {
    // CreateSsoToken no cambia datos, pero emite una credencial: va detrás del interruptor.
    this.assertWrite('CreateSsoToken');
    const r = await this.request(
      'CreateSsoToken',
      {
        client_id: input.clientId,
        user_id: input.userId,
        destination: input.destination,
        service_id: input.serviceId,
        domain_id: input.domainId,
        sso_redirect_path: input.redirectPath,
      },
      S.createSsoTokenSchema,
      { retry: false, keepSecrets: ['access_token'] },
    );
    return { redirectUrl: r.redirect_url };
  }

  // ── clientes ──────────────────────────────────────────────────────────────

  async addClient(input: NewClientInput): Promise<{ clientId: number; userId: number | null }> {
    this.assertWrite('AddClient');
    const r = await this.request(
      'AddClient',
      {
        ...addressFields(input),
        email: input.email,
        password2: input.password,
        language: input.language ?? 'spanish',
        clientip: input.clientIp,
        marketingoptin: input.marketingOptIn ?? false,
        currency: 1,
        // El panel da la bienvenida; WHMCS no envía su email de alta con el enlace a su área de cliente.
        noemail: true,
      },
      S.addClientSchema,
      { retry: false },
    );
    return { clientId: r.clientid, userId: r.owner_user_id ?? r.owner_id };
  }

  async findClientIdByEmail(email: string): Promise<number | null> {
    const r = await this.request('GetClients', { search: email, limitnum: 25 }, S.getClientsSchema, { retry: true });
    // `search` es un LIKE sobre nombre, empresa y email: se exige el email exacto.
    const wanted = email.trim().toLowerCase();
    return r.clients.find(c => c.email.trim().toLowerCase() === wanted)?.id ?? null;
  }

  async getClientDetails(clientId: number): Promise<ClientDetails> {
    const r = await this.request('GetClientsDetails', { clientid: clientId, stats: true }, S.getClientDetailsSchema, { retry: true });
    const c = r.client;
    return {
      clientId: c.id,
      firstName: c.firstname,
      lastName: c.lastname,
      companyName: c.companyname,
      email: c.email,
      address1: c.address1,
      address2: c.address2,
      city: c.city,
      state: c.state,
      postcode: c.postcode,
      country: c.countrycode ?? c.country ?? '',
      phoneNumber: c.phonenumber,
      taxId: c.tax_id,
      status: c.status,
      currencyCode: c.currency_code ?? 'EUR',
      language: c.language,
      creditCents: c.credit,
      defaultGateway: c.defaultgateway,
      createdAt: c.datecreated,
      emailOptOut: c.emailoptout,
      stats: r.stats
        ? {
            unpaidInvoices: r.stats.numunpaidinvoices,
            unpaidCents: r.stats.unpaidinvoicesamount,
            overdueInvoices: r.stats.numoverdueinvoices,
            overdueCents: r.stats.overdueinvoicesbalance,
            activeServices: r.stats.productsnumactive,
            activeDomains: r.stats.numactivedomains,
            activeTickets: r.stats.numactivetickets,
          }
        : null,
    };
  }

  async updateClient(clientId: number, input: UpdateClientInput): Promise<void> {
    this.assertWrite('UpdateClient');
    await this.request(
      'UpdateClient',
      {
        clientid: clientId,
        ...addressFields(input),
        email: input.email,
        language: input.language,
        emailoptout: input.emailOptOut,
        paymentmethod: input.defaultGateway,
        skipvalidation: false,
      },
      S.ackSchema,
      { retry: true },
    );
  }

  async listContacts(clientId: number): Promise<Contact[]> {
    const r = await this.request('GetContacts', { userid: clientId, limitnum: 250 }, S.getContactsSchema, { retry: true });
    return r.contacts.map(c => ({
      contactId: c.id,
      clientId: c.userid,
      firstName: c.firstname,
      lastName: c.lastname,
      companyName: c.companyname,
      email: c.email,
      address1: c.address1,
      address2: c.address2,
      city: c.city,
      state: c.state,
      postcode: c.postcode,
      country: c.country,
      phoneNumber: c.phonenumber,
      taxId: c.tax_id,
      emails: {
        general: c.generalemails,
        invoices: c.invoiceemails,
        domains: c.domainemails,
        products: c.productemails,
        support: c.supportemails,
      },
    }));
  }

  async addContact(clientId: number, input: ContactInput): Promise<{ contactId: number }> {
    this.assertWrite('AddContact');
    const r = await this.request(
      'AddContact',
      { clientid: clientId, ...addressFields(input), email: input.email, ...contactEmailFields(input.emails) },
      S.addContactSchema,
      { retry: false },
    );
    return { contactId: r.contactid };
  }

  async updateContact(contactId: number, input: Partial<ContactInput>): Promise<void> {
    this.assertWrite('UpdateContact');
    await this.request(
      'UpdateContact',
      { contactid: contactId, ...addressFields(input), email: input.email, ...contactEmailFields(input.emails) },
      S.ackSchema,
      { retry: true },
    );
  }

  async deleteContact(contactId: number): Promise<void> {
    this.assertWrite('DeleteContact');
    await this.request('DeleteContact', { contactid: contactId }, S.ackSchema, { retry: false });
  }

  // ── facturas y saldo ──────────────────────────────────────────────────────

  async listInvoices(clientId: number, filter: ListInvoicesFilter = {}): Promise<{ total: number; invoices: InvoiceSummary[] }> {
    const r = await this.request(
      'GetInvoices',
      {
        userid: clientId,
        status: filter.status,
        limitstart: filter.offset ?? 0,
        limitnum: filter.limit ?? 50,
        orderby: 'id',
        order: 'desc',
      },
      S.getInvoicesSchema,
      { retry: true },
    );
    const invoices = r.invoices.map(row => ({
      invoiceId: row.id,
      invoiceNumber: row.invoicenum,
      clientId: row.userid,
      status: row.status,
      date: row.date,
      dueDate: row.duedate,
      datePaid: row.datepaid,
      subtotalCents: row.subtotal,
      taxCents: row.tax + row.tax2,
      creditCents: row.credit,
      totalCents: row.total,
      // GetInvoices no trae `balance`: una factura no pagada se debe entera (salvo crédito aplicado).
      balanceCents: isOpenInvoice(row.status) ? Math.max(0, row.total) : 0,
      currencyCode: row.currencycode,
      paymentMethod: row.paymentmethod,
    }));
    return { total: r.totalresults ?? invoices.length, invoices };
  }

  async getInvoice(invoiceId: number): Promise<InvoiceDetail | null> {
    try {
      const r = await this.request('GetInvoice', { invoiceid: invoiceId }, S.getInvoiceSchema, { retry: true });
      return {
        invoiceId: r.invoiceid,
        invoiceNumber: r.invoicenum,
        clientId: r.userid,
        status: r.status,
        date: r.date,
        dueDate: r.duedate,
        datePaid: r.datepaid,
        subtotalCents: r.subtotal,
        taxCents: r.tax + r.tax2,
        creditCents: r.credit,
        totalCents: r.total,
        balanceCents: r.balance,
        currencyCode: r.currencycode,
        paymentMethod: r.paymentmethod,
        notes: r.notes,
        lines: r.items.map(i => ({ id: i.id, type: i.type, relId: i.relid, description: i.description, amountCents: i.amount, taxed: i.taxed })),
        transactions: r.transactions.map(t => ({ transactionId: t.transid, date: t.date, gateway: t.gateway, amountCents: t.amountin })),
      };
    } catch (error) {
      if (isNotFound(error)) return null;
      throw error;
    }
  }

  async listCredits(clientId: number): Promise<CreditEntry[]> {
    const r = await this.request('GetCredits', { clientid: clientId }, S.getCreditsSchema, { retry: true });
    return r.credits.map(c => ({ creditId: c.id, date: c.date, description: c.description, amountCents: c.amount, relInvoiceId: c.relid || null }));
  }

  async listTransactions(clientId: number): Promise<Transaction[]> {
    const r = await this.request('GetTransactions', { clientid: clientId }, S.getTransactionsSchema, { retry: true });
    return r.transactions.map(t => ({
      id: t.id,
      invoiceId: t.invoiceid || null,
      date: t.date,
      gateway: t.gateway,
      description: t.description,
      amountInCents: t.amountin,
      amountOutCents: t.amountout,
      feesCents: t.fees,
    }));
  }

  async applyCredit(invoiceId: number, amountCents: number): Promise<void> {
    this.assertWrite('ApplyCredit');
    await this.request('ApplyCredit', { invoiceid: invoiceId, amount: centsToDecimal(amountCents), noemail: true }, S.ackSchema, { retry: false });
  }

  // ── formas de pago ────────────────────────────────────────────────────────

  async listPayMethods(clientId: number): Promise<PayMethod[]> {
    const r = await this.request('GetPayMethods', { clientid: clientId }, S.getPayMethodsSchema, { retry: true });
    const methods = r.paymethods.map((p, index) => ({
      payMethodId: p.id,
      clientId,
      type: payMethodType(p.type),
      description: p.description,
      gateway: p.gateway_name,
      lastFour: p.card_last_four ?? null,
      expiry: p.expiry_date,
      cardType: p.card_type,
      isDefault: p.is_default ?? index === 0,
    }));
    return methods;
  }

  async addPayMethod(clientId: number, input: NewPayMethodInput): Promise<{ payMethodId: number }> {
    this.assertWrite('AddPayMethod');
    const fields: Fields =
      input.type === 'remote_card'
        ? {
            clientid: clientId,
            type: 'RemoteCreditCard',
            gateway_module_name: input.gateway,
            remote_token: input.remoteToken,
            description: input.description,
            set_as_default: input.setDefault ?? false,
          }
        : {
            clientid: clientId,
            type: 'BankAccount',
            bank_name: input.bankName,
            bank_account: input.iban.replace(/\s+/g, ''),
            // WHMCS exige `bank_code` en las cuentas bancarias: se saca del IBAN (integración, 2026-12-19).
            bank_code: bankCodeFromIban(input.iban),
            bank_account_type: 'Checking',
            description: input.description ?? input.accountHolder,
            set_as_default: input.setDefault ?? false,
          };
    const r = await this.request('AddPayMethod', fields, S.addPayMethodSchema, { retry: false });
    return { payMethodId: r.paymethodid };
  }

  async updatePayMethod(clientId: number, payMethodId: number, input: { setDefault?: boolean; description?: string }): Promise<void> {
    this.assertWrite('UpdatePayMethod');
    await this.request(
      'UpdatePayMethod',
      { clientid: clientId, paymethodid: payMethodId, set_as_default: input.setDefault, description: input.description },
      S.ackSchema,
      { retry: true },
    );
  }

  async deletePayMethod(clientId: number, payMethodId: number): Promise<void> {
    this.assertWrite('DeletePayMethod');
    await this.request('DeletePayMethod', { clientid: clientId, paymethodid: payMethodId }, S.ackSchema, { retry: false });
  }

  async listPaymentGateways(): Promise<PaymentGateway[]> {
    const r = await this.request('GetPaymentMethods', {}, S.getPaymentMethodsSchema, { retry: true });
    return r.paymentmethods.map(m => ({ module: m.module, displayName: m.displayname }));
  }

  // Cobro de facturas (área «cuenta»). Ninguna de las dos se reintenta: un reintento podría cobrar o
  // registrar el pago dos veces.
  async capturePayment(invoiceId: number): Promise<void> {
    this.assertWrite('CapturePayment');
    await this.request('CapturePayment', { invoiceid: invoiceId }, S.ackSchema, { retry: false });
  }

  async addInvoicePayment(input: InvoicePaymentRecord): Promise<void> {
    this.assertWrite('AddInvoicePayment');
    await this.request(
      'AddInvoicePayment',
      {
        invoiceid: input.invoiceId,
        transid: input.transactionId,
        gateway: input.gateway,
        date: input.date,
        amount: centsToDecimal(input.amountCents),
        fees: input.feesCents === undefined ? undefined : centsToDecimal(input.feesCents),
        noemail: false,
      },
      S.ackSchema,
      { retry: false },
    );
  }

  // ── catálogo y pedidos ────────────────────────────────────────────────────

  async listProducts(filter: { pids?: readonly number[]; gid?: number } = {}): Promise<CatalogProduct[]> {
    const r = await this.request('GetProducts', { pid: filter.pids?.join(','), gid: filter.gid }, S.getProductsSchema, { retry: true });
    return r.products.map(p => ({
      pid: p.pid,
      gid: p.gid,
      name: decodeEntities(p.name),
      type: p.type,
      module: p.module,
      description: p.description,
      payType: p.paytype,
      pricing: toPricing(p.pricing),
    }));
  }

  async listTldPricing(currencyId?: number): Promise<TldPrice[]> {
    const r = await this.request('GetTLDPricing', { currencyid: currencyId }, S.tldPricingSchema, { retry: true });
    const currency = r.currency?.code ?? 'EUR';
    return Object.entries(r.pricing).map(([tld, p]) => ({
      tld: tld.startsWith('.') ? tld : `.${tld}`,
      registerCents: firstYear(p.register),
      transferCents: firstYear(p.transfer),
      renewCents: firstYear(p.renew),
      currency,
    }));
  }

  async listOrders(clientId: number, filter: { limit?: number; offset?: number } = {}): Promise<{ total: number; orders: Order[] }> {
    const r = await this.request(
      'GetOrders',
      { userid: clientId, limitstart: filter.offset ?? 0, limitnum: filter.limit ?? 50 },
      S.getOrdersSchema,
      { retry: true },
    );
    const orders = r.orders.map(o => ({
      orderId: o.id,
      orderNumber: o.ordernum,
      clientId: o.userid,
      date: o.date,
      amountCents: o.amount,
      paymentMethod: o.paymentmethod,
      paymentStatus: o.paymentstatus,
      status: o.status,
      invoiceId: o.invoiceid || null,
      lines: o.lineitems.map(l => ({
        type: l.type,
        relId: l.relid,
        product: l.product,
        domain: l.domain,
        billingCycle: l.billingcycle,
        amountCents: l.amount,
        status: l.status,
      })),
    }));
    return { total: r.totalresults ?? orders.length, orders };
  }

  async addOrder(input: NewOrderInput): Promise<NewOrderResult> {
    this.assertWrite('AddOrder');
    const fields: Fields = {
      clientid: input.clientId,
      paymentmethod: input.paymentMethod,
      promocode: input.promoCode,
      clientip: input.clientIp,
      noinvoiceemail: false,
    };
    let index = 0;
    for (const p of input.products ?? []) {
      fields[`pid[${index}]`] = p.pid;
      fields[`billingcycle[${index}]`] = p.billingCycle;
      fields[`domain[${index}]`] = p.domain;
      if (p.configOptions && Object.keys(p.configOptions).length > 0) fields[`configoptions[${index}]`] = encodePhpArrayParam(p.configOptions);
      if (p.customFields && Object.keys(p.customFields).length > 0) fields[`customfields[${index}]`] = encodePhpArrayParam(p.customFields);
      index += 1;
    }
    for (const d of input.domains ?? []) {
      fields[`domain[${index}]`] = d.domain;
      fields[`domaintype[${index}]`] = d.type;
      fields[`regperiod[${index}]`] = d.years;
      fields[`idprotection[${index}]`] = d.idProtection ?? false;
      if (d.eppCode) fields[`eppcode[${index}]`] = d.eppCode;
      d.nameservers?.slice(0, 5).forEach((ns, i) => (fields[`nameserver${i + 1}`] = ns));
      index += 1;
    }
    // Un pedido perdido puede haberse creado: nunca se reintenta (se comprueba con GetOrders).
    const r = await this.request('AddOrder', fields, S.addOrderSchema, { retry: false });
    return { orderId: r.orderid, invoiceId: r.invoiceid || null, serviceIds: splitIds(r.serviceids), domainIds: splitIds(r.domainids) };
  }

  // ── servicios ─────────────────────────────────────────────────────────────

  async listServices(clientId: number): Promise<Service[]> {
    const rows: z.output<typeof S.serviceRowSchema>[] = [];
    for (let page = 0; page < MAX_PAGES; page += 1) {
      const r = await this.request(
        'GetClientsProducts',
        { clientid: clientId, limitstart: page * PAGE_SIZE, limitnum: PAGE_SIZE, stats: false },
        S.getClientsProductsSchema,
        { retry: true },
      );
      rows.push(...r.products);
      if (r.products.length < PAGE_SIZE || rows.length >= (r.totalresults ?? 0)) break;
    }
    // Defensa en profundidad: aunque el filtro sea por cliente, nunca se devuelve un servicio de otro.
    return rows.filter(row => row.clientid === clientId).map(toService);
  }

  async listAddons(clientId: number): Promise<ServiceAddon[]> {
    const r = await this.request('GetClientsAddons', { clientid: clientId }, S.getClientsAddonsSchema, { retry: true });
    return r.addons.map(a => ({
      addonId: a.id,
      serviceId: a.serviceid,
      name: a.name,
      status: a.status,
      nextDueDate: a.nextduedate,
      billingCycle: a.billingcycle,
      recurringCents: a.recurringamount,
    }));
  }

  async quoteUpgrade(input: UpgradeInput): Promise<UpgradeQuote> {
    const r = await this.request('UpgradeProduct', { ...upgradeFields(input), calconly: true }, S.upgradeQuoteSchema, { retry: true });
    return {
      priceCents: r.price,
      newRecurringCents: r.newrecurringamount,
      daysUntilRenewal: r.daysuntilrenewal,
      description: [r.originalvalue, r.newvalue ?? r.newproductname].filter(Boolean).join(' → '),
    };
  }

  async upgradeService(input: UpgradeInput): Promise<{ orderId: number; invoiceId: number | null }> {
    this.assertWrite('UpgradeProduct');
    const r = await this.request('UpgradeProduct', { ...upgradeFields(input), calconly: false }, S.upgradeResultSchema, { retry: false });
    return { orderId: r.orderid, invoiceId: r.invoiceid || null };
  }

  async changeServicePassword(serviceId: number, newPassword: string): Promise<void> {
    this.assertWrite('ModuleChangePw');
    await this.request('ModuleChangePw', { serviceid: serviceId, servicepassword: newPassword }, S.ackSchema, { retry: false });
  }

  async requestCancellation(serviceId: number, input: { type: 'Immediate' | 'End of Billing Period'; reason: string }): Promise<void> {
    this.assertWrite('AddCancelRequest');
    await this.request('AddCancelRequest', { serviceid: serviceId, type: input.type, reason: input.reason }, S.ackSchema, { retry: false });
  }

  // ── soporte ───────────────────────────────────────────────────────────────

  async listDepartments(): Promise<SupportDepartment[]> {
    const r = await this.request('GetSupportDepartments', { ignore_dept_assignments: true }, S.getDepartmentsSchema, { retry: true });
    return r.departments.map(d => ({ departmentId: d.id, name: d.name }));
  }

  async listTickets(clientId: number, filter: { status?: string; limit?: number; offset?: number } = {}): Promise<{ total: number; tickets: TicketSummary[] }> {
    const r = await this.request(
      'GetTickets',
      {
        clientid: clientId,
        status: filter.status,
        limitstart: filter.offset ?? 0,
        limitnum: filter.limit ?? 50,
        ignore_dept_assignments: true,
      },
      S.getTicketsSchema,
      { retry: true },
    );
    const tickets = r.tickets.filter(t => t.userid === clientId).map(toTicketSummary);
    return { total: r.totalresults ?? tickets.length, tickets };
  }

  async getTicket(ticketId: number): Promise<TicketDetail | null> {
    try {
      const r = await this.request('GetTicket', { ticketid: ticketId, repliessort: 'ASC' }, S.getTicketSchema, { retry: true });
      return {
        ...toTicketSummary({ ...r, id: r.ticketid }),
        messages: r.replies.map(reply => ({
          replyId: reply.replyid,
          date: reply.date,
          author: reply.admin ? 'staff' : 'client',
          authorName: reply.admin ?? reply.name,
          message: reply.message,
          attachments: reply.attachments.map(a => ({ index: a.index, filename: a.filename })),
        })),
      };
    } catch (error) {
      if (isNotFound(error)) return null;
      throw error;
    }
  }

  async ticketCounts(clientId: number): Promise<TicketCounts> {
    const { tickets } = await this.listTickets(clientId, { limit: 250 });
    return countTickets(tickets);
  }

  async openTicket(input: OpenTicketInput): Promise<{ ticketId: number; tid: string }> {
    this.assertWrite('OpenTicket');
    const r = await this.request(
      'OpenTicket',
      {
        clientid: input.clientId,
        deptid: input.departmentId,
        subject: input.subject,
        message: input.message,
        priority: input.priority,
        serviceid: input.related?.kind === 'service' ? input.related.id : undefined,
        domainid: input.related?.kind === 'domain' ? input.related.id : undefined,
        attachments: encodeAttachments(input.attachments),
        markdown: true,
      },
      S.openTicketSchema,
      { retry: false },
    );
    return { ticketId: r.id, tid: r.tid };
  }

  async replyTicket(input: TicketReplyInput): Promise<void> {
    this.assertWrite('AddTicketReply');
    await this.request(
      'AddTicketReply',
      { ticketid: input.ticketId, clientid: input.clientId, message: input.message, attachments: encodeAttachments(input.attachments), markdown: true },
      S.ackSchema,
      { retry: false },
    );
  }

  async closeTicket(ticketId: number): Promise<void> {
    this.assertWrite('UpdateTicket');
    await this.request('UpdateTicket', { ticketid: ticketId, status: 'Closed' }, S.ackSchema, { retry: true });
  }

  async getTicketAttachment(input: { ticketId: number; replyId: number; type: 'ticket' | 'reply'; index: number }): Promise<TicketAttachment> {
    const r = await this.request(
      'GetTicketAttachment',
      { relatedid: input.type === 'ticket' ? input.ticketId : input.replyId, type: input.type, index: input.index },
      S.getTicketAttachmentSchema,
      { retry: true },
    );
    return { filename: r.filename, dataBase64: r.data };
  }

  // ── dominios ──────────────────────────────────────────────────────────────

  async listDomains(clientId: number): Promise<Domain[]> {
    const rows: z.output<typeof S.domainRowSchema>[] = [];
    for (let page = 0; page < MAX_PAGES; page += 1) {
      const r = await this.request(
        'GetClientsDomains',
        { clientid: clientId, limitstart: page * PAGE_SIZE, limitnum: PAGE_SIZE },
        S.getClientsDomainsSchema,
        { retry: true },
      );
      rows.push(...r.domains);
      if (r.domains.length < PAGE_SIZE || rows.length >= (r.totalresults ?? 0)) break;
    }
    return rows.filter(row => row.userid === clientId).map(toDomain);
  }

  async setDomainAutoRenew(domainId: number, autoRenew: boolean): Promise<void> {
    this.assertWrite('UpdateClientDomain');
    await this.request('UpdateClientDomain', { domainid: domainId, donotrenew: !autoRenew }, S.ackSchema, { retry: true });
  }

  async renewDomain(domainId: number, years: number): Promise<{ invoiceId: number | null }> {
    this.assertWrite('DomainRenew');
    const r = await this.request('DomainRenew', { domainid: domainId, regperiod: years }, S.domainRenewSchema, { retry: false });
    return { invoiceId: r.invoiceid || null };
  }

  async checkDomainAvailability(domain: string): Promise<DomainAvailability> {
    const r = await this.request('DomainWhois', { domain }, S.domainWhoisSchema, { retry: true });
    const status = r.status.toLowerCase();
    // El whois de WHMCS para .es no es fiable (Red.es solo responde a IPs acreditadas): da «available» para
    // dominios registrados (p. ej. google.es, comprobado 2026-12-21). Un .es libre según WHMCS queda «sin dato».
    if (status === 'available' && /\.es$/i.test(domain)) return { domain, status: 'unknown' };
    return { domain, status: status === 'available' ? 'available' : status === 'unavailable' ? 'unavailable' : 'unknown' };
  }

  async getDomainNameservers(domainId: number): Promise<string[]> {
    const r = await this.request('DomainGetNameservers', { domainid: domainId }, S.nameserversSchema, { retry: true });
    return [r.ns1, r.ns2, r.ns3, r.ns4, r.ns5].filter((ns): ns is string => !!ns);
  }

  async updateDomainNameservers(domainId: number, nameservers: string[]): Promise<void> {
    this.assertWrite('DomainUpdateNameservers');
    const fields: Fields = { domainid: domainId };
    nameservers.slice(0, 5).forEach((ns, i) => (fields[`ns${i + 1}`] = ns));
    await this.request('DomainUpdateNameservers', fields, S.ackSchema, { retry: false });
  }

  async getDomainLock(domainId: number): Promise<boolean | null> {
    const r = await this.request('DomainGetLockingStatus', { domainid: domainId }, S.lockingSchema, { retry: true });
    if (r.lockstatus === null) return null;
    return r.lockstatus.toLowerCase() === 'locked';
  }

  async setDomainLock(domainId: number, locked: boolean): Promise<void> {
    this.assertWrite('DomainUpdateLockingStatus');
    await this.request('DomainUpdateLockingStatus', { domainid: domainId, lockstatus: locked }, S.ackSchema, { retry: false });
  }

  async requestDomainEpp(domainId: number): Promise<{ eppCode: string | null }> {
    this.assertWrite('DomainRequestEPP');
    const r = await this.request('DomainRequestEPP', { domainid: domainId }, S.eppSchema, { retry: false, keepSecrets: ['eppcode'] });
    return { eppCode: r.eppcode };
  }

  async getDomainWhois(domainId: number): Promise<DomainWhoisInfo> {
    const r = await this.request('DomainGetWhoisInfo', { domainid: domainId }, S.whoisInfoSchema, { retry: true });
    return parseWhoisInfo(r);
  }

  async updateDomainWhois(domainId: number, info: DomainWhoisInfo): Promise<void> {
    this.assertWrite('DomainUpdateWhoisInfo');
    await this.request('DomainUpdateWhoisInfo', { domainid: domainId, xml: whoisToXml(info) }, S.ackSchema, { retry: false });
  }

  async setDomainIdProtection(domainId: number, enabled: boolean): Promise<void> {
    this.assertWrite('DomainToggleIdProtect');
    await this.request('DomainToggleIdProtect', { domainid: domainId, idprotect: enabled }, S.ackSchema, { retry: false });
  }

  // ── compra (área «compra», 2026-12-19) ────────────────────────────────────

  async setDomainRegistrar(domainId: number, registrar: string): Promise<void> {
    this.assertWrite('UpdateClientDomain');
    await this.request('UpdateClientDomain', { domainid: domainId, registrar }, S.ackSchema, { retry: false });
  }

  async recordInvoicePayment(input: RecordInvoicePaymentInput): Promise<void> {
    this.assertWrite('AddInvoicePayment');
    await this.request(
      'AddInvoicePayment',
      { invoiceid: input.invoiceId, transid: input.transactionId, gateway: input.gateway, amount: centsToDecimal(input.amountCents), noemail: false },
      S.ackSchema,
      { retry: false },
    );
  }

  // ── fontanería ────────────────────────────────────────────────────────────

  private assertWrite(action: string): void {
    if (this.writeEnabled) return;
    if (this.ticketWritesEnabled && TICKET_WRITE_ACTIONS.has(action)) return;
    this.o.logger?.warn({ action, status: 'skipped', durationMs: 0, correlationId: 'n/a', kind: 'writes_disabled' });
    throw writesDisabled('whmcs', action);
  }

  private async request<TSchema extends z.ZodTypeAny>(action: string, fields: Fields, schema: TSchema, options: RequestOptions): Promise<z.output<TSchema>> {
    const correlationId = newCorrelationId();
    const body = this.buildBody(action, fields);
    let attempt = 0;
    for (;;) {
      attempt += 1;
      const startedAt = Date.now();
      try {
        const result = await this.attempt(action, body, schema, correlationId, options);
        this.o.logger?.info({ action, status: 'success', httpStatus: result.httpStatus, durationMs: Date.now() - startedAt, correlationId, attempt });
        return result.value;
      } catch (error) {
        const e = isProviderError(error)
          ? error
          : new ProviderError(transportMessage(error), { provider: 'whmcs', action, kind: 'network', correlationId, cause: error });
        const canRetry = options.retry && e.retryable && attempt <= this.o.maxRetries;
        this.o.logger?.[canRetry ? 'warn' : 'error']({
          action,
          status: canRetry ? 'retry' : 'error',
          httpStatus: e.httpStatus,
          durationMs: Date.now() - startedAt,
          correlationId,
          attempt,
          kind: e.kind,
        });
        if (!canRetry) throw e;
        await this.sleep(DEFAULT_BACKOFF_MS * 2 ** (attempt - 1));
      }
    }
  }

  private async attempt<TSchema extends z.ZodTypeAny>(
    action: string,
    body: string,
    schema: TSchema,
    correlationId: string,
    options: RequestOptions,
  ): Promise<{ value: z.output<TSchema>; httpStatus: number }> {
    const target = this.o.proxyUrl ?? this.o.apiUrl;
    const headers: Record<string, string> = {
      'content-type': 'application/x-www-form-urlencoded; charset=utf-8',
      accept: 'application/json',
      'x-cloudin-correlation-id': correlationId,
    };
    if (this.o.proxyUrl) {
      headers['x-target-url'] = this.o.apiUrl;
      if (this.o.proxyToken) headers['x-ola-token'] = this.o.proxyToken;
    }
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.o.timeoutMs);
    let response: Response;
    try {
      response = await this.fetchImpl(target, { method: 'POST', headers, body, signal: controller.signal, cache: 'no-store' });
    } catch (error) {
      const aborted = controller.signal.aborted;
      throw new ProviderError(aborted ? `sin respuesta en ${this.o.timeoutMs} ms` : transportMessage(error), {
        provider: 'whmcs',
        action,
        kind: aborted ? 'timeout' : 'network',
        correlationId,
        cause: error,
      });
    } finally {
      clearTimeout(timer);
    }

    const httpStatus = response.status;
    const raw = await response.text().catch(() => '');
    if (httpStatus >= 500) throw new ProviderError(`HTTP ${httpStatus}`, { provider: 'whmcs', action, kind: 'server_error', httpStatus, correlationId });
    if (httpStatus >= 400) {
      // WHMCS responde 403 con el sobre JSON cuando falta un permiso de la credencial: se clasifica por el mensaje.
      let message: string | undefined;
      try {
        const env = S.whmcsEnvelopeSchema.safeParse(JSON.parse(raw));
        message = env.success ? env.data.message : undefined;
      } catch {
        message = undefined;
      }
      const kind = message ? classifyApiError(message) : 'client_error';
      throw new ProviderError(message ?? `HTTP ${httpStatus}`, { provider: 'whmcs', action, kind: kind === 'api_error' ? 'client_error' : kind, httpStatus, correlationId });
    }

    let parsed: unknown;
    try {
      parsed = JSON.parse(raw) as unknown;
    } catch (error) {
      throw new ProviderError('la respuesta no es JSON', { provider: 'whmcs', action, kind: 'invalid_response', httpStatus, correlationId, cause: error });
    }
    // Antes de validar nada: fuera contraseñas, hashes y tokens que WHMCS devuelve sin pedirlos.
    const clean = stripSecretsExcept(parsed, options.keepSecrets ?? []);

    const envelope = S.whmcsEnvelopeSchema.safeParse(clean);
    if (!envelope.success) throw new ProviderError('respuesta sin «result»', { provider: 'whmcs', action, kind: 'invalid_response', httpStatus, correlationId });
    if (envelope.data.result !== 'success') {
      const message = envelope.data.message ?? 'WHMCS devolvió un error';
      throw new ProviderError(message, { provider: 'whmcs', action, kind: classifyApiError(message), httpStatus, correlationId });
    }
    const validated = schema.safeParse(clean);
    if (!validated.success) {
      throw new ProviderError(`forma inesperada: ${validated.error.issues.slice(0, 3).map(i => i.path.join('.')).join(', ')}`, {
        provider: 'whmcs',
        action,
        kind: 'invalid_response',
        httpStatus,
        correlationId,
      });
    }
    return { value: validated.data as z.output<TSchema>, httpStatus };
  }

  private buildBody(action: string, fields: Fields): string {
    const params = new URLSearchParams();
    params.set('identifier', this.o.identifier);
    params.set('secret', this.o.secret);
    params.set('action', action);
    params.set('responsetype', 'json');
    for (const [key, value] of Object.entries(fields)) {
      if (value === undefined || value === null) continue;
      params.set(key, typeof value === 'boolean' ? (value ? '1' : '0') : String(value));
    }
    if (this.o.proxyUrl && this.o.proxyToken) params.set(PROXY_TOKEN_FIELD, this.o.proxyToken);
    return params.toString();
  }
}

// ─── utilidades exportadas (con pruebas) ─────────────────────────────────────

/** `1210` → `"12.10"`. */
export function centsToDecimal(cents: number): string {
  if (!Number.isInteger(cents)) throw new TypeError('el importe debe ir en céntimos enteros');
  const sign = cents < 0 ? '-' : '';
  const abs = Math.abs(cents);
  return `${sign}${Math.trunc(abs / 100)}.${String(abs % 100).padStart(2, '0')}`;
}

export function classifyApiError(message: string): 'permission_denied' | 'not_found' | 'unsupported' | 'api_error' {
  if (/invalid permissions|not allowed/i.test(message)) return 'permission_denied';
  if (/not found|invalid (invoice|ticket|domain|service|client) id|id not found/i.test(message)) return 'not_found';
  if (/registrar function not supported|not supported/i.test(message)) return 'unsupported';
  return 'api_error';
}

export function stripSecretsExcept(value: unknown, keep: readonly string[]): unknown {
  return S.stripSecrets(value, keep);
}

function isNotFound(error: unknown): boolean {
  return isProviderError(error) && error.kind === 'not_found';
}

function isOpenInvoice(status: string): boolean {
  return ['unpaid', 'payment pending', 'collections'].includes(status.toLowerCase());
}

function addressFields(input: Partial<Omit<ContactInput, 'emails'>>): Fields {
  return {
    firstname: input.firstName,
    lastname: input.lastName,
    companyname: input.companyName ?? undefined,
    address1: input.address1,
    address2: input.address2 ?? undefined,
    city: input.city,
    state: input.state,
    postcode: input.postcode,
    country: input.country,
    phonenumber: input.phoneNumber ?? undefined,
    tax_id: input.taxId ?? undefined,
  };
}

function contactEmailFields(emails: ContactInput['emails']): Fields {
  if (!emails) return {};
  return {
    generalemails: emails.general,
    invoiceemails: emails.invoices,
    domainemails: emails.domains,
    productemails: emails.products,
    supportemails: emails.support,
  };
}

function payMethodType(type: string): PayMethod['type'] {
  const t = type.toLowerCase();
  if (t.includes('remote') && t.includes('bank')) return 'remote_bank';
  if (t.includes('remote')) return 'remote_card';
  if (t.includes('bank')) return 'bank_account';
  return 'card';
}

const CYCLES: readonly BillingCycle[] = ['monthly', 'quarterly', 'semiannually', 'annually', 'biennially', 'triennially'];
const SETUP_KEYS: Record<string, BillingCycle> = {
  msetupfee: 'monthly',
  qsetupfee: 'quarterly',
  ssetupfee: 'semiannually',
  asetupfee: 'annually',
  bsetupfee: 'biennially',
  tsetupfee: 'triennially',
};

function toPricing(pricing: unknown): ProductPricing | null {
  if (!pricing || typeof pricing !== 'object' || Array.isArray(pricing)) return null;
  const record = pricing as Record<string, Record<string, unknown>>;
  const currency = record.EUR ? 'EUR' : Object.keys(record)[0];
  if (!currency) return null;
  const p = record[currency] ?? {};
  const price = (v: unknown) => {
    const n = Number(v);
    return Number.isFinite(n) && n >= 0 ? Math.round(n * 100) : null;
  };
  const cycles: ProductPricing['cycles'] = {};
  for (const c of CYCLES) cycles[c] = price(p[c]);
  const setupFees: ProductPricing['setupFees'] = {};
  for (const [key, cycle] of Object.entries(SETUP_KEYS)) setupFees[cycle] = price(p[key]);
  return { currency, prefix: decodeEntities(String(p.prefix ?? '')), suffix: decodeEntities(String(p.suffix ?? ' €')), cycles, setupFees };
}

function firstYear(value: unknown): number | null {
  if (!value || typeof value !== 'object') return null;
  const record = value as Record<string, unknown>;
  const v = record['1'] ?? record['1.00'] ?? Object.values(record)[0];
  const n = Number(v);
  return Number.isFinite(n) && n >= 0 ? Math.round(n * 100) : null;
}

function splitIds(value: string | null): number[] {
  if (!value) return [];
  return value
    .split(',')
    .map(v => Number(v.trim()))
    .filter(n => Number.isInteger(n) && n > 0);
}

function upgradeFields(input: UpgradeInput): Fields {
  const fields: Fields = {
    serviceid: input.serviceId,
    type: input.type,
    paymentmethod: input.paymentMethod,
    newproductid: input.newProductId,
    newproductbillingcycle: input.newBillingCycle,
  };
  for (const [id, value] of Object.entries(input.configOptions ?? {})) fields[`configoptions[${id}]`] = value;
  return fields;
}

export function toService(row: z.output<typeof S.serviceRowSchema>): Service {
  return {
    serviceId: row.id,
    clientId: row.clientid,
    orderId: row.orderid,
    pid: row.pid,
    productName: decodeEntities(row.name),
    groupName: decodeEntities(row.groupname),
    domain: row.domain,
    status: row.status,
    registrationDate: row.regdate,
    nextDueDate: row.nextduedate,
    billingCycle: row.billingcycle,
    recurringCents: row.recurringamount,
    firstPaymentCents: row.firstpaymentamount,
    paymentMethod: row.paymentmethod,
    paymentMethodName: row.paymentmethodname,
    serverId: row.serverid || null,
    serverName: row.servername,
    serverHostname: row.serverhostname,
    serverIp: row.serverip,
    dedicatedIp: row.dedicatedip,
    assignedIps: (row.assignedips ?? '').split(/[\s,]+/).filter(Boolean),
    username: row.username,
    suspensionReason: row.suspensionreason,
    usage: {
      diskMb: row.diskusage,
      diskLimitMb: row.disklimit,
      bandwidthMb: row.bwusage,
      bandwidthLimitMb: row.bwlimit,
      updatedAt: row.lastupdate,
    },
    configOptions: row.configoptions.map(o => ({ option: String(o.option ?? ''), value: String(o.value ?? '') })),
    // Campos personalizados con nombre de secreto (contraseña root, clave de licencia, token…): fuera ya en el
    // adaptador, como las contraseñas de servicio (integración, 2026-12-19).
    customFields: row.customfields
      .map(f => ({ name: String(f.name ?? ''), value: String(f.value ?? '') }))
      .filter(f => !isSecretCustomFieldName(f.name)),
  };
}

const SECRET_CUSTOM_FIELD = /contrase|password|passwd|\bpass\b|clave|secret|token|api[ _-]?key|licen[cs]e[ _-]?key|\bpin\b|passphrase|private[ _-]?key|epp|auth[ _-]?code/i;

/** ¿El nombre del campo personalizado sugiere que su valor es un secreto? */
export function isSecretCustomFieldName(name: string): boolean {
  return SECRET_CUSTOM_FIELD.test(name.normalize('NFD').replace(/[\u0300-\u036f]/g, ''));
}

/**
 * Código de la entidad a partir del IBAN: en España, los 4 dígitos tras el control (ES91 **2100** …); en
 * el resto, los 4 primeros caracteres del BBAN (el identificador del banco en casi todos los países SEPA).
 */
export function bankCodeFromIban(iban: string): string {
  const clean = iban.replace(/\s+/g, '').toUpperCase();
  return clean.length >= 8 ? clean.slice(4, 8) : '';
}

export function toDomain(row: z.output<typeof S.domainRowSchema>): Domain {
  return {
    domainId: row.id,
    clientId: row.userid,
    domain: row.domainname.toLowerCase(),
    status: row.status,
    registrationDate: row.regdate,
    expiryDate: row.expirydate,
    nextDueDate: row.nextduedate,
    recurringCents: row.recurringamount,
    registrationPeriod: row.regperiod,
    registrationType: row.regtype,
    registrar: row.registrar,
    autoRenew: !row.donotrenew,
    dnsManagement: row.dnsmanagement,
    emailForwarding: row.emailforwarding,
    idProtection: row.idprotection,
    nameservers: extractNameservers(row.nameservers),
    paymentMethod: row.paymentmethod,
  };
}

function extractNameservers(value: unknown): string[] {
  if (!value || typeof value !== 'object') return [];
  return Object.values(value as Record<string, unknown>).filter((v): v is string => typeof v === 'string' && v.length > 0);
}

function toTicketSummary(r: {
  id: number;
  tid: string;
  userid: number;
  deptid: number;
  deptname: string | null;
  subject: string;
  status: string;
  priority: string;
  date: string | null;
  lastreply: string | null;
  service: string | null;
}): TicketSummary {
  return {
    ticketId: r.id,
    tid: r.tid,
    clientId: r.userid,
    departmentId: r.deptid,
    departmentName: r.deptname,
    subject: decodeEntities(r.subject),
    status: r.status,
    priority: r.priority,
    date: r.date,
    lastReply: r.lastreply,
    related: parseRelated(r.service),
  };
}

/** WHMCS guarda el servicio asociado como `S123` (servicio) o `D45` (dominio). */
export function parseRelated(value: string | null): TicketSummary['related'] {
  const m = /^([SD])(\d+)$/i.exec(value ?? '');
  if (!m) return null;
  return { kind: m[1]!.toUpperCase() === 'S' ? 'service' : 'domain', id: Number(m[2]) };
}

export function countTickets(tickets: readonly TicketSummary[]): TicketCounts {
  const counts: TicketCounts = { open: 0, answered: 0, customerReply: 0, closed: 0 };
  for (const t of tickets) {
    const s = t.status.toLowerCase();
    if (s === 'closed') counts.closed += 1;
    else if (s === 'answered') counts.answered += 1;
    else if (s === 'customer-reply') counts.customerReply += 1;
    else counts.open += 1;
  }
  return counts;
}

/** Adjuntos para OpenTicket/AddTicketReply: base64 de un JSON `[{name, data}]`. */
function encodeAttachments(files: readonly TicketAttachmentUpload[] | undefined): string | undefined {
  if (!files || files.length === 0) return undefined;
  return Buffer.from(JSON.stringify(files.map(f => ({ name: f.name, data: f.dataBase64 }))), 'utf8').toString('base64');
}

const WHOIS_LABELS: Record<keyof DomainWhoisContact, string[]> = {
  firstName: ['First Name', 'Firstname'],
  lastName: ['Last Name', 'Lastname'],
  companyName: ['Company Name', 'Organisation Name', 'Organization Name', 'Company'],
  email: ['Email', 'Email Address'],
  address1: ['Address 1', 'Address1', 'Address'],
  address2: ['Address 2', 'Address2'],
  city: ['City'],
  state: ['State', 'Region'],
  postcode: ['Postcode', 'ZIP Code', 'Postal Code'],
  country: ['Country'],
  phoneNumber: ['Phone Number', 'Phone'],
};

const ROLES: readonly DomainContactRole[] = ['Registrant', 'Admin', 'Tech', 'Billing'];

/** `DomainGetWhoisInfo` devuelve `{ Registrant: { "First Name": "…" }, … }` con etiquetas que varían por registrador. */
export function parseWhoisInfo(raw: Record<string, unknown>): DomainWhoisInfo {
  const info: DomainWhoisInfo = {};
  for (const role of ROLES) {
    const block = raw[role];
    if (!block || typeof block !== 'object') continue;
    const b = block as Record<string, unknown>;
    const pick = (key: keyof DomainWhoisContact) => {
      for (const label of WHOIS_LABELS[key]) {
        const v = b[label];
        if (typeof v === 'string') return v;
      }
      return '';
    };
    info[role] = {
      firstName: pick('firstName'),
      lastName: pick('lastName'),
      companyName: pick('companyName') || null,
      email: pick('email'),
      address1: pick('address1'),
      address2: pick('address2') || null,
      city: pick('city'),
      state: pick('state'),
      postcode: pick('postcode'),
      country: pick('country'),
      phoneNumber: pick('phoneNumber'),
    };
  }
  return info;
}

function xmlEscape(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

/** `DomainUpdateWhoisInfo` recibe un XML con la misma estructura que devuelve DomainGetWhoisInfo. */
export function whoisToXml(info: DomainWhoisInfo): string {
  const blocks = ROLES.filter(role => info[role]).map(role => {
    const c = info[role]!;
    const fields = (Object.keys(WHOIS_LABELS) as (keyof DomainWhoisContact)[])
      .map(key => `<${WHOIS_LABELS[key][0]!.replace(/\s+/g, '_')}>${xmlEscape(String(c[key] ?? ''))}</${WHOIS_LABELS[key][0]!.replace(/\s+/g, '_')}>`)
      .join('');
    return `<${role}>${fields}</${role}>`;
  });
  return `<contactdetails>${blocks.join('')}</contactdetails>`;
}

export function decodeEntities(s: string): string {
  return s
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#0?39;/g, "'")
    .replace(/&euro;/g, '€');
}

function newCorrelationId(): string {
  return globalThis.crypto?.randomUUID?.() ?? `whmcs-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

function transportMessage(error: unknown): string {
  if (error instanceof Error) return `${error.name}: ${error.message}`;
  return String(error);
}
