import { ProviderError, writesDisabled } from '../errors';
import { DEMO_PASSWORD, DEMO_USERS, MOCK_CLIENTS, MOCK_DEPARTMENTS, MOCK_DOMAINS, MOCK_PRODUCTS, MOCK_SERVICES, MOCK_SERVICE_CONFIG_OPTIONS, MOCK_SERVICE_CUSTOM_FIELDS } from './mock-data';
import { countTickets } from './http';
import type {
  Billing,
  CatalogProduct,
  ClientDetails,
  Contact,
  ContactInput,
  CreditEntry,
  Domain,
  DomainAvailability,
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
  Service,
  ServiceAddon,
  SsoDestination,
  SupportDepartment,
  TicketAttachment,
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
 * WHMCS simulado en memoria (modo demo, pruebas y desarrollo). Copia el diseño del de OLA
 * (packages/whmcs/src/mock-client.ts): determinista, ids desde bases fijas, reloj inyectable, y solo
 * los comportamientos de WHMCS de los que depende el panel (email duplicado, propiedad por cliente,
 * factura por pedido…).
 *
 * Las escrituras cambian el estado en memoria (sobreviven mientras viva el proceso) y respetan
 * `writeEnabled`, para poder probar también la pantalla de «todavía no disponible».
 */

export interface MockBillingOptions {
  writeEnabled?: boolean;
  now?: () => Date;
}

interface MockUser {
  userId: number;
  email: string;
  password: string;
  clientIds: number[];
}

interface MockTicket extends TicketDetail {
  attachmentsData: Record<string, TicketAttachment>;
}

const DAY = 86_400_000;

export class MockBilling implements Billing {
  readonly source = 'mock' as const;
  readonly writeEnabled: boolean;
  readonly ticketWritesEnabled: boolean;
  private readonly now: () => Date;

  private users: MockUser[] = [];
  private clients = new Map<number, ClientDetails>();
  private services: Service[] = [];
  private domains: Domain[] = [];
  private invoices: InvoiceDetail[] = [];
  private contacts: Contact[] = [];
  private payMethods: PayMethod[] = [];
  private orders: Order[] = [];
  private tickets: MockTicket[] = [];
  private credits: (CreditEntry & { clientId: number })[] = [];
  private transactions: (Transaction & { clientId: number })[] = [];
  private locks = new Map<number, boolean>();
  private whois = new Map<number, DomainWhoisInfo>();
  private nextId = 20_000;

  constructor(options: MockBillingOptions = {}) {
    this.writeEnabled = options.writeEnabled ?? true;
    this.ticketWritesEnabled = this.writeEnabled;
    this.now = options.now ?? (() => new Date());
    this.seed();
  }

  // ── acceso ────────────────────────────────────────────────────────────────

  async validateLogin(email: string, password: string): Promise<ValidatedLogin | null> {
    const user = this.users.find(u => u.email === email.trim().toLowerCase());
    if (!user || user.password !== password) return null;
    return { userId: user.userId, twoFactorEnabled: false };
  }

  async clientsForUser(input: { userId: number; email: string }): Promise<UserClientLink[]> {
    const user = this.users.find(u => u.userId === input.userId);
    return (user?.clientIds ?? []).map((clientId, i) => ({ clientId, isOwner: i === 0 }));
  }

  async sendPasswordReset(email: string): Promise<void> {
    this.assertWrite('ResetPassword');
    void email; // WHMCS respondería igual exista o no la cuenta.
  }

  async createSsoToken(input: { clientId: number; destination: SsoDestination }): Promise<{ redirectUrl: string }> {
    this.assertWrite('CreateSsoToken');
    return { redirectUrl: `https://panel.cloudin.pro/oauth/singlesignon.php?access_token=mock-${input.clientId}-${input.destination}` };
  }

  // ── clientes ──────────────────────────────────────────────────────────────

  async addClient(input: NewClientInput): Promise<{ clientId: number; userId: number | null }> {
    this.assertWrite('AddClient');
    const email = input.email.trim().toLowerCase();
    if (this.users.some(u => u.email === email)) {
      throw new ProviderError('A user already exists with that email address', { provider: 'whmcs', action: 'AddClient', kind: 'api_error' });
    }
    const clientId = this.id();
    const userId = this.id();
    this.clients.set(clientId, {
      ...input,
      email,
      clientId,
      status: 'Active',
      currencyCode: 'EUR',
      language: input.language ?? 'spanish',
      creditCents: 0,
      defaultGateway: 'stripe',
      createdAt: this.day(0),
      emailOptOut: !(input.marketingOptIn ?? false),
      stats: null,
    });
    this.users.push({ userId, email, password: input.password, clientIds: [clientId] });
    return { clientId, userId };
  }

  async findClientIdByEmail(email: string): Promise<number | null> {
    const wanted = email.trim().toLowerCase();
    for (const c of this.clients.values()) if (c.email === wanted) return c.clientId;
    return null;
  }

  async getClientDetails(clientId: number): Promise<ClientDetails> {
    const c = this.clients.get(clientId);
    if (!c) throw notFound('GetClientsDetails');
    const unpaid = this.invoices.filter(i => i.clientId === clientId && i.status === 'Unpaid');
    const overdue = unpaid.filter(i => i.dueDate !== null && i.dueDate < this.day(0));
    return {
      ...c,
      stats: {
        unpaidInvoices: unpaid.length,
        unpaidCents: unpaid.reduce((s, i) => s + i.balanceCents, 0),
        overdueInvoices: overdue.length,
        overdueCents: overdue.reduce((s, i) => s + i.balanceCents, 0),
        activeServices: this.services.filter(s => s.clientId === clientId && s.status === 'Active').length,
        activeDomains: this.domains.filter(d => d.clientId === clientId && d.status === 'Active').length,
        activeTickets: this.tickets.filter(t => t.clientId === clientId && t.status !== 'Closed').length,
      },
    };
  }

  async updateClient(clientId: number, input: UpdateClientInput): Promise<void> {
    this.assertWrite('UpdateClient');
    const c = this.clients.get(clientId);
    if (!c) throw notFound('UpdateClient');
    const { defaultGateway, ...rest } = input;
    this.clients.set(clientId, { ...c, ...definedOnly(rest), defaultGateway: defaultGateway ?? c.defaultGateway });
  }

  async listContacts(clientId: number): Promise<Contact[]> {
    return this.contacts.filter(c => c.clientId === clientId).map(c => ({ ...c }));
  }

  async addContact(clientId: number, input: ContactInput): Promise<{ contactId: number }> {
    this.assertWrite('AddContact');
    const contactId = this.id();
    this.contacts.push({
      ...input,
      contactId,
      clientId,
      emails: { general: false, invoices: false, domains: false, products: false, support: false, ...input.emails },
    });
    return { contactId };
  }

  async updateContact(contactId: number, input: Partial<ContactInput>): Promise<void> {
    this.assertWrite('UpdateContact');
    const c = this.contacts.find(x => x.contactId === contactId);
    if (!c) throw notFound('UpdateContact');
    const { emails, ...rest } = input;
    Object.assign(c, definedOnly(rest));
    if (emails) c.emails = { ...c.emails, ...emails };
  }

  async deleteContact(contactId: number): Promise<void> {
    this.assertWrite('DeleteContact');
    this.contacts = this.contacts.filter(c => c.contactId !== contactId);
  }

  // ── facturas y saldo ──────────────────────────────────────────────────────

  async listInvoices(clientId: number, filter: ListInvoicesFilter = {}): Promise<{ total: number; invoices: InvoiceSummary[] }> {
    const all = this.invoices
      .filter(i => i.clientId === clientId && (!filter.status || i.status === filter.status))
      .sort((a, b) => b.invoiceId - a.invoiceId);
    const offset = filter.offset ?? 0;
    const page = all.slice(offset, offset + (filter.limit ?? 50));
    return { total: all.length, invoices: page.map(({ lines: _l, transactions: _t, notes: _n, ...summary }) => summary) };
  }

  async getInvoice(invoiceId: number): Promise<InvoiceDetail | null> {
    const i = this.invoices.find(x => x.invoiceId === invoiceId);
    return i ? structuredClone(i) : null;
  }

  async listCredits(clientId: number): Promise<CreditEntry[]> {
    return this.credits.filter(c => c.clientId === clientId).map(({ clientId: _c, ...rest }) => rest);
  }

  async listTransactions(clientId: number): Promise<Transaction[]> {
    return this.transactions.filter(t => t.clientId === clientId).map(({ clientId: _c, ...rest }) => rest);
  }

  async applyCredit(invoiceId: number, amountCents: number): Promise<void> {
    this.assertWrite('ApplyCredit');
    const inv = this.invoices.find(i => i.invoiceId === invoiceId);
    if (!inv) throw notFound('ApplyCredit');
    const client = this.clients.get(inv.clientId)!;
    const amount = Math.min(amountCents, client.creditCents, inv.balanceCents);
    client.creditCents -= amount;
    inv.creditCents += amount;
    inv.balanceCents -= amount;
    if (inv.balanceCents === 0) {
      inv.status = 'Paid';
      inv.datePaid = this.day(0);
    }
  }

  // ── formas de pago ────────────────────────────────────────────────────────

  async listPayMethods(clientId: number): Promise<PayMethod[]> {
    return this.payMethods.filter(p => p.clientId === clientId).map(p => ({ ...p }));
  }

  async addPayMethod(clientId: number, input: NewPayMethodInput): Promise<{ payMethodId: number }> {
    this.assertWrite('AddPayMethod');
    const payMethodId = this.id();
    if (input.setDefault) for (const p of this.payMethods) if (p.clientId === clientId) p.isDefault = false;
    this.payMethods.push(
      input.type === 'remote_card'
        ? { payMethodId, clientId, type: 'remote_card', description: input.description ?? 'Tarjeta', gateway: input.gateway, lastFour: '4242', expiry: '12/29', cardType: 'Visa', isDefault: input.setDefault ?? false }
        : {
            payMethodId,
            clientId,
            type: 'bank_account',
            description: input.description ?? input.accountHolder,
            gateway: 'directdebit',
            lastFour: input.iban.replace(/\s+/g, '').slice(-4),
            expiry: null,
            cardType: null,
            isDefault: input.setDefault ?? false,
          },
    );
    return { payMethodId };
  }

  async updatePayMethod(clientId: number, payMethodId: number, input: { setDefault?: boolean; description?: string }): Promise<void> {
    this.assertWrite('UpdatePayMethod');
    const p = this.payMethods.find(x => x.payMethodId === payMethodId && x.clientId === clientId);
    if (!p) throw notFound('UpdatePayMethod');
    if (input.setDefault) for (const q of this.payMethods) if (q.clientId === clientId) q.isDefault = q.payMethodId === payMethodId;
    if (input.description !== undefined) p.description = input.description;
  }

  async deletePayMethod(clientId: number, payMethodId: number): Promise<void> {
    this.assertWrite('DeletePayMethod');
    this.payMethods = this.payMethods.filter(p => !(p.payMethodId === payMethodId && p.clientId === clientId));
  }

  async listPaymentGateways(): Promise<PaymentGateway[]> {
    return [
      { module: 'stripe', displayName: 'Tarjeta de crédito o débito' },
      { module: 'banktransfer', displayName: 'Transferencia bancaria' },
      { module: 'directdebit', displayName: 'Domiciliación bancaria' },
    ];
  }

  // Cobro de facturas (área «cuenta»).
  async capturePayment(invoiceId: number): Promise<void> {
    this.assertWrite('CapturePayment');
    const inv = this.invoices.find(i => i.invoiceId === invoiceId);
    if (!inv) throw notFound('CapturePayment');
    if (inv.balanceCents <= 0 || inv.status !== 'Unpaid') throw new ProviderError('Invoice is not unpaid', { provider: 'whmcs', action: 'CapturePayment', kind: 'api_error' });
    const card = this.payMethods.find(p => p.clientId === inv.clientId && p.isDefault && (p.type === 'remote_card' || p.type === 'card'));
    if (!card) throw new ProviderError('Payment Attempt Failed', { provider: 'whmcs', action: 'CapturePayment', kind: 'api_error' });
    this.recordPayment(inv, `ch_mock_${this.id()}`, card.gateway ?? 'stripe', inv.balanceCents);
  }

  async addInvoicePayment(input: InvoicePaymentRecord): Promise<void> {
    this.assertWrite('AddInvoicePayment');
    const inv = this.invoices.find(i => i.invoiceId === input.invoiceId);
    if (!inv) throw notFound('AddInvoicePayment');
    this.recordPayment(inv, input.transactionId, input.gateway, input.amountCents);
  }

  private recordPayment(inv: InvoiceDetail, transactionId: string, gateway: string, amountCents: number): void {
    const date = this.dateTime(0);
    inv.transactions.push({ transactionId, date, gateway, amountCents });
    inv.balanceCents = Math.max(0, inv.balanceCents - amountCents);
    if (inv.balanceCents === 0) {
      inv.status = 'Paid';
      inv.datePaid = this.day(0);
    }
    this.transactions.push({ clientId: inv.clientId, id: this.id(), invoiceId: inv.invoiceId, date: this.day(0), gateway, description: `Pago de la factura #${inv.invoiceId}`, amountInCents: amountCents, amountOutCents: 0, feesCents: 0 });
  }

  // ── catálogo y pedidos ────────────────────────────────────────────────────

  async listProducts(filter: { pids?: readonly number[]; gid?: number } = {}): Promise<CatalogProduct[]> {
    return MOCK_PRODUCTS.filter(p => (!filter.pids || filter.pids.includes(p.pid)) && (filter.gid === undefined || p.gid === filter.gid)).map(p => ({
      pid: p.pid,
      gid: p.gid,
      name: p.name,
      type: p.type,
      module: p.module,
      description: '',
      payType: 'recurring',
      pricing: {
        currency: 'EUR',
        prefix: '',
        suffix: ' €',
        cycles: { monthly: cents(p.monthly), annually: cents(p.annually) },
        setupFees: { monthly: 0, annually: 0 },
      },
    }));
  }

  async listTldPricing(): Promise<TldPrice[]> {
    return [
      { tld: '.es', registerCents: 995, transferCents: 995, renewCents: 995, currency: 'EUR' },
      { tld: '.com', registerCents: 1395, transferCents: 1395, renewCents: 1395, currency: 'EUR' },
      { tld: '.net', registerCents: 1495, transferCents: 1495, renewCents: 1495, currency: 'EUR' },
      { tld: '.org', registerCents: 1495, transferCents: 1495, renewCents: 1495, currency: 'EUR' },
      { tld: '.eu', registerCents: 995, transferCents: 995, renewCents: 995, currency: 'EUR' },
      { tld: '.pro', registerCents: 2495, transferCents: 2495, renewCents: 2495, currency: 'EUR' },
    ];
  }

  async listOrders(clientId: number, filter: { limit?: number; offset?: number } = {}): Promise<{ total: number; orders: Order[] }> {
    const all = this.orders.filter(o => o.clientId === clientId).sort((a, b) => b.orderId - a.orderId);
    const offset = filter.offset ?? 0;
    return { total: all.length, orders: structuredClone(all.slice(offset, offset + (filter.limit ?? 50))) };
  }

  async addOrder(input: NewOrderInput): Promise<NewOrderResult> {
    this.assertWrite('AddOrder');
    if (!this.clients.has(input.clientId)) throw notFound('AddOrder');
    const orderId = this.id();
    const lines: InvoiceDetail['lines'] = [];
    const serviceIds: number[] = [];
    const domainIds: number[] = [];
    for (const p of input.products ?? []) {
      const product = MOCK_PRODUCTS.find(x => x.pid === p.pid);
      if (!product) throw new ProviderError('Invalid Product ID', { provider: 'whmcs', action: 'AddOrder', kind: 'api_error' });
      const amount = cents(p.billingCycle === 'monthly' ? product.monthly : product.annually) ?? 0;
      const serviceId = this.id();
      serviceIds.push(serviceId);
      this.services.push(this.serviceFrom({ clientId: input.clientId, serviceId, pid: p.pid, domain: p.domain ?? null, status: 'Pending', cycle: p.billingCycle === 'monthly' ? 'Monthly' : 'Annually', amount: amount / 100, dueInDays: 0, server: null }));
      lines.push({ id: this.id(), type: 'Hosting', relId: serviceId, description: `${product.group} - ${product.name}${p.domain ? ` (${p.domain})` : ''}`, amountCents: amount, taxed: true });
    }
    for (const d of input.domains ?? []) {
      const tld = `.${d.domain.split('.').slice(1).join('.')}`;
      const price = (await this.listTldPricing()).find(t => t.tld === tld);
      const amount = ((d.type === 'register' ? price?.registerCents : price?.transferCents) ?? 1495) * d.years;
      const domainId = this.id();
      domainIds.push(domainId);
      this.domains.push({
        domainId,
        clientId: input.clientId,
        domain: d.domain.toLowerCase(),
        status: d.type === 'register' ? 'Pending' : 'Pending Transfer',
        registrationDate: this.day(0),
        expiryDate: null,
        nextDueDate: this.day(0),
        recurringCents: amount,
        registrationPeriod: d.years,
        registrationType: d.type === 'register' ? 'Register' : 'Transfer',
        registrar: 'dondominio',
        autoRenew: true,
        dnsManagement: true,
        emailForwarding: false,
        idProtection: d.idProtection ?? false,
        nameservers: d.nameservers ?? ['ns1.cloudinhosting.com', 'ns2.cloudinhosting.com'],
        paymentMethod: input.paymentMethod,
      });
      lines.push({ id: this.id(), type: d.type === 'register' ? 'DomainRegister' : 'DomainTransfer', relId: domainId, description: `${d.type === 'register' ? 'Registro' : 'Transferencia'} de dominio - ${d.domain} - ${d.years} año(s)`, amountCents: amount, taxed: true });
    }
    const invoiceId = this.addInvoice(input.clientId, lines, 'Unpaid', 0, 7, input.paymentMethod);
    this.orders.push({
      orderId,
      orderNumber: String(1_000_000_000 + orderId),
      clientId: input.clientId,
      date: this.day(0),
      amountCents: lines.reduce((s, l) => s + l.amountCents, 0),
      paymentMethod: input.paymentMethod,
      paymentStatus: 'Unpaid',
      status: 'Pending',
      invoiceId,
      lines: lines.map(l => ({ type: l.type ?? 'Hosting', relId: l.relId, product: l.description, domain: null, billingCycle: null, amountCents: l.amountCents, status: 'Pending' })),
    });
    return { orderId, invoiceId, serviceIds, domainIds };
  }

  // ── servicios ─────────────────────────────────────────────────────────────

  async listServices(clientId: number): Promise<Service[]> {
    return this.services.filter(s => s.clientId === clientId).map(s => structuredClone(s));
  }

  async listAddons(clientId: number): Promise<ServiceAddon[]> {
    const owned = new Set(this.services.filter(s => s.clientId === clientId).map(s => s.serviceId));
    return owned.has(5201)
      ? [{ addonId: 901, serviceId: 5201, name: 'Backup automatizado Int.', status: 'Active', nextDueDate: this.day(17), billingCycle: 'Monthly', recurringCents: 500 }]
      : [];
  }

  async quoteUpgrade(input: UpgradeInput): Promise<UpgradeQuote> {
    const s = this.services.find(x => x.serviceId === input.serviceId);
    if (!s) throw notFound('UpgradeProduct');
    const target = MOCK_PRODUCTS.find(p => p.pid === input.newProductId);
    const newRecurring = target ? cents(s.billingCycle === 'Monthly' ? target.monthly : target.annually) : null;
    const diff = Math.max(0, (newRecurring ?? s.recurringCents) - s.recurringCents);
    return { priceCents: Math.round(diff / 2), newRecurringCents: newRecurring, daysUntilRenewal: 15, description: `${s.productName} → ${target?.name ?? s.productName}` };
  }

  async upgradeService(input: UpgradeInput): Promise<{ orderId: number; invoiceId: number | null }> {
    this.assertWrite('UpgradeProduct');
    const quote = await this.quoteUpgrade(input);
    const s = this.services.find(x => x.serviceId === input.serviceId)!;
    const invoiceId = this.addInvoice(s.clientId, [{ id: this.id(), type: 'Upgrade', relId: s.serviceId, description: `Cambio de plan: ${quote.description}`, amountCents: quote.priceCents, taxed: true }], 'Unpaid', 0, 7, input.paymentMethod);
    return { orderId: this.id(), invoiceId };
  }

  async changeServicePassword(serviceId: number, newPassword: string): Promise<void> {
    this.assertWrite('ModuleChangePw');
    if (!this.services.some(s => s.serviceId === serviceId)) throw notFound('ModuleChangePw');
    void newPassword;
  }

  async requestCancellation(serviceId: number, input: { type: 'Immediate' | 'End of Billing Period'; reason: string }): Promise<void> {
    this.assertWrite('AddCancelRequest');
    const s = this.services.find(x => x.serviceId === serviceId);
    if (!s) throw notFound('AddCancelRequest');
    void input;
    s.status = input.type === 'Immediate' ? 'Cancelled' : s.status;
  }

  // ── soporte ───────────────────────────────────────────────────────────────

  async listDepartments(): Promise<SupportDepartment[]> {
    return MOCK_DEPARTMENTS.map(d => ({ ...d }));
  }

  async listTickets(clientId: number, filter: { status?: string; limit?: number; offset?: number } = {}): Promise<{ total: number; tickets: TicketSummary[] }> {
    const all = this.tickets.filter(t => t.clientId === clientId && (!filter.status || t.status === filter.status)).sort((a, b) => b.ticketId - a.ticketId);
    const offset = filter.offset ?? 0;
    return { total: all.length, tickets: all.slice(offset, offset + (filter.limit ?? 50)).map(({ messages: _m, attachmentsData: _a, ...t }) => t) };
  }

  async getTicket(ticketId: number): Promise<TicketDetail | null> {
    const t = this.tickets.find(x => x.ticketId === ticketId);
    if (!t) return null;
    const { attachmentsData: _a, ...rest } = t;
    return structuredClone(rest);
  }

  async ticketCounts(clientId: number): Promise<TicketCounts> {
    return countTickets((await this.listTickets(clientId, { limit: 1000 })).tickets);
  }

  async openTicket(input: OpenTicketInput): Promise<{ ticketId: number; tid: string }> {
    this.assertWrite('OpenTicket');
    const ticketId = this.id();
    const tid = `CLD-${String(ticketId).padStart(6, '0')}`;
    const dept = MOCK_DEPARTMENTS.find(d => d.departmentId === input.departmentId);
    const client = this.clients.get(input.clientId);
    const replyId = this.id();
    const attachmentsData: Record<string, TicketAttachment> = {};
    (input.attachments ?? []).forEach((a, index) => (attachmentsData[`${replyId}:${index}`] = { filename: a.name, dataBase64: a.dataBase64 }));
    this.tickets.push({
      ticketId,
      tid,
      clientId: input.clientId,
      departmentId: input.departmentId,
      departmentName: dept?.name ?? null,
      subject: input.subject,
      status: 'Open',
      priority: input.priority,
      date: this.dateTime(0),
      lastReply: this.dateTime(0),
      related: input.related ?? null,
      messages: [
        {
          replyId,
          date: this.dateTime(0),
          author: 'client',
          authorName: client ? `${client.firstName} ${client.lastName}` : 'Cliente',
          message: input.message,
          attachments: (input.attachments ?? []).map((a, index) => ({ index, filename: a.name })),
        },
      ],
      attachmentsData,
    });
    return { ticketId, tid };
  }

  async replyTicket(input: TicketReplyInput): Promise<void> {
    this.assertWrite('AddTicketReply');
    const t = this.tickets.find(x => x.ticketId === input.ticketId);
    if (!t) throw notFound('AddTicketReply');
    const replyId = this.id();
    (input.attachments ?? []).forEach((a, index) => (t.attachmentsData[`${replyId}:${index}`] = { filename: a.name, dataBase64: a.dataBase64 }));
    const client = this.clients.get(input.clientId);
    t.messages.push({
      replyId,
      date: this.dateTime(0),
      author: 'client',
      authorName: client ? `${client.firstName} ${client.lastName}` : 'Cliente',
      message: input.message,
      attachments: (input.attachments ?? []).map((a, index) => ({ index, filename: a.name })),
    });
    t.status = 'Customer-Reply';
    t.lastReply = this.dateTime(0);
  }

  async closeTicket(ticketId: number): Promise<void> {
    this.assertWrite('UpdateTicket');
    const t = this.tickets.find(x => x.ticketId === ticketId);
    if (!t) throw notFound('UpdateTicket');
    t.status = 'Closed';
  }

  async getTicketAttachment(input: { ticketId: number; replyId: number; type: 'ticket' | 'reply'; index: number }): Promise<TicketAttachment> {
    const t = this.tickets.find(x => x.ticketId === input.ticketId);
    const a = t?.attachmentsData[`${input.replyId}:${input.index}`];
    if (!a) throw notFound('GetTicketAttachment');
    return { ...a };
  }

  // ── dominios ──────────────────────────────────────────────────────────────

  async listDomains(clientId: number): Promise<Domain[]> {
    return this.domains.filter(d => d.clientId === clientId).map(d => structuredClone(d));
  }

  async setDomainAutoRenew(domainId: number, autoRenew: boolean): Promise<void> {
    this.assertWrite('UpdateClientDomain');
    this.domain(domainId, 'UpdateClientDomain').autoRenew = autoRenew;
  }

  async renewDomain(domainId: number, years: number): Promise<{ invoiceId: number | null }> {
    this.assertWrite('DomainRenew');
    const d = this.domain(domainId, 'DomainRenew');
    const invoiceId = this.addInvoice(d.clientId, [{ id: this.id(), type: 'Domain', relId: d.domainId, description: `Renovación de dominio - ${d.domain} - ${years} año(s)`, amountCents: d.recurringCents * years, taxed: true }], 'Unpaid', 0, 7, d.paymentMethod ?? 'stripe');
    return { invoiceId };
  }

  async checkDomainAvailability(domain: string): Promise<DomainAvailability> {
    const name = domain.trim().toLowerCase();
    // Regla del simulado: ocupados los que ya están en la demo y los que contienen «ocupado» o «google».
    const taken = this.domains.some(d => d.domain === name) || /ocupado|google|cloudin/.test(name);
    return { domain: name, status: taken ? 'unavailable' : 'available' };
  }

  async getDomainNameservers(domainId: number): Promise<string[]> {
    return [...this.domain(domainId, 'DomainGetNameservers').nameservers];
  }

  async updateDomainNameservers(domainId: number, nameservers: string[]): Promise<void> {
    this.assertWrite('DomainUpdateNameservers');
    this.domain(domainId, 'DomainUpdateNameservers').nameservers = [...nameservers];
  }

  async getDomainLock(domainId: number): Promise<boolean | null> {
    this.domain(domainId, 'DomainGetLockingStatus');
    return this.locks.get(domainId) ?? true;
  }

  async setDomainLock(domainId: number, locked: boolean): Promise<void> {
    this.assertWrite('DomainUpdateLockingStatus');
    this.domain(domainId, 'DomainUpdateLockingStatus');
    this.locks.set(domainId, locked);
  }

  async requestDomainEpp(domainId: number): Promise<{ eppCode: string | null }> {
    this.assertWrite('DomainRequestEPP');
    this.domain(domainId, 'DomainRequestEPP');
    return { eppCode: `DEMO-EPP-${domainId}` };
  }

  async getDomainWhois(domainId: number): Promise<DomainWhoisInfo> {
    const d = this.domain(domainId, 'DomainGetWhoisInfo');
    const stored = this.whois.get(domainId);
    if (stored) return structuredClone(stored);
    const c = this.clients.get(d.clientId)!;
    const contact = {
      firstName: c.firstName,
      lastName: c.lastName,
      companyName: c.companyName,
      email: c.email,
      address1: c.address1,
      address2: null,
      city: c.city,
      state: c.state,
      postcode: c.postcode,
      country: c.country,
      phoneNumber: c.phoneNumber ?? '',
    };
    return { Registrant: contact, Admin: { ...contact }, Tech: { ...contact } };
  }

  async updateDomainWhois(domainId: number, info: DomainWhoisInfo): Promise<void> {
    this.assertWrite('DomainUpdateWhoisInfo');
    this.domain(domainId, 'DomainUpdateWhoisInfo');
    this.whois.set(domainId, structuredClone(info));
  }

  async setDomainIdProtection(domainId: number, enabled: boolean): Promise<void> {
    this.assertWrite('DomainToggleIdProtect');
    this.domain(domainId, 'DomainToggleIdProtect').idProtection = enabled;
  }

  // ── compra (área «compra», 2026-12-19) ────────────────────────────────────

  async setDomainRegistrar(domainId: number, registrar: string): Promise<void> {
    this.assertWrite('UpdateClientDomain');
    this.domain(domainId, 'UpdateClientDomain').registrar = registrar;
  }

  async recordInvoicePayment(input: RecordInvoicePaymentInput): Promise<void> {
    this.assertWrite('AddInvoicePayment');
    const inv = this.invoices.find(i => i.invoiceId === input.invoiceId);
    if (!inv) throw notFound('AddInvoicePayment');
    if (inv.transactions.some(t => t.transactionId === input.transactionId)) {
      throw new ProviderError('Transaction ID already exists', { provider: 'whmcs', action: 'AddInvoicePayment', kind: 'api_error' });
    }
    inv.transactions.push({ transactionId: input.transactionId, date: this.day(0), gateway: input.gateway, amountCents: input.amountCents });
    inv.balanceCents = Math.max(0, inv.balanceCents - input.amountCents);
    if (inv.balanceCents === 0) {
      inv.status = 'Paid';
      inv.datePaid = this.day(0);
    }
  }

  // ── semilla ───────────────────────────────────────────────────────────────

  private seed(): void {
    for (const u of DEMO_USERS) this.users.push({ userId: u.userId, email: u.email, password: DEMO_PASSWORD, clientIds: [...u.clientIds] });
    for (const c of MOCK_CLIENTS) {
      this.clients.set(c.clientId, {
        ...c,
        address2: null,
        status: 'Active',
        currencyCode: 'EUR',
        language: 'spanish',
        defaultGateway: 'stripe',
        createdAt: this.day(-900),
        emailOptOut: false,
        stats: null,
      });
    }
    for (const s of MOCK_SERVICES) this.services.push(this.serviceFrom(s));
    for (const d of MOCK_DOMAINS) {
      this.domains.push({
        domainId: d.domainId,
        clientId: d.clientId,
        domain: d.domain,
        status: d.status,
        registrationDate: this.day(d.expiresInDays - 365 * 3),
        expiryDate: this.day(d.expiresInDays),
        nextDueDate: this.day(d.expiresInDays),
        recurringCents: Math.round(d.amount * 100),
        registrationPeriod: 1,
        registrationType: 'Register',
        registrar: d.registrar,
        autoRenew: d.autoRenew,
        dnsManagement: true,
        emailForwarding: false,
        idProtection: false,
        nameservers: [...d.nameservers],
        paymentMethod: 'stripe',
      });
    }

    // Facturas de la demo: varias pagadas, una pendiente y una vencida (la del dedicado suspendido).
    const paid = (clientId: number, daysAgo: number, desc: string, amount: number, gateway = 'stripe') => {
      const id = this.addInvoice(clientId, [{ id: this.id(), type: 'Hosting', relId: null, description: desc, amountCents: Math.round(amount * 100), taxed: true }], 'Paid', -daysAgo, 0, gateway);
      this.transactions.push({ clientId, id: this.id(), invoiceId: id, date: this.day(-daysAgo), gateway, description: `Pago de la factura #${id}`, amountInCents: Math.round(amount * 121), amountOutCents: 0, feesCents: 0 });
    };
    paid(9001, 320, 'Hosting Web - Premium (panaderia-espiga-demo.es) - Anual', 89.5);
    paid(9001, 95, 'Plan SEO 10 palabras Basic - Mensual', 149);
    paid(9001, 64, 'Servidores VPS - CVPS 1 - Mensual', 29);
    paid(9001, 34, 'Servidores VPS - CVPS 1 - Mensual', 29, 'banktransfer');
    paid(9001, 4, 'Plan SEO 10 palabras Basic - Mensual', 149);
    this.addInvoice(9001, [
      { id: this.id(), type: 'Hosting', relId: 5203, description: 'Servidor dedicado Starter (dedicado.espiga-demo.es) - Mensual', amountCents: 8900, taxed: true },
    ], 'Unpaid', -13, -6, 'stripe');
    this.addInvoice(9001, [
      { id: this.id(), type: 'Hosting', relId: 5102, description: 'Hosting Web - Starter (blog-espiga-demo.com) - Mensual', amountCents: 495, taxed: true },
      { id: this.id(), type: 'Domain', relId: 8102, description: 'Renovación de dominio - blog-espiga-demo.com - 1 año', amountCents: 1395, taxed: true },
    ], 'Unpaid', -2, 9, 'stripe');
    paid(9002, 30, 'Hosting Web - Empresarial (taller-otro-demo.es) - Anual', 149.5);

    this.credits.push({ clientId: 9001, creditId: this.id(), date: this.day(-40), description: 'Abono por incidencia de servicio', amountCents: 1500, relInvoiceId: null });

    this.payMethods.push(
      { payMethodId: 301, clientId: 9001, type: 'remote_card', description: 'Tarjeta de empresa', gateway: 'stripe', lastFour: '4242', expiry: '08/28', cardType: 'Visa', isDefault: true },
      { payMethodId: 302, clientId: 9001, type: 'bank_account', description: 'Cuenta principal', gateway: 'directdebit', lastFour: '0042', expiry: null, cardType: null, isDefault: false },
      { payMethodId: 303, clientId: 9002, type: 'remote_card', description: 'Tarjeta', gateway: 'stripe', lastFour: '1881', expiry: '01/27', cardType: 'Mastercard', isDefault: true },
    );

    this.contacts.push({
      contactId: 401,
      clientId: 9001,
      firstName: 'Pablo',
      lastName: 'Contable Demo',
      companyName: 'Asesoría Ficticia Demo',
      email: 'contabilidad@cloudin.test',
      address1: 'Calle Inventada 40',
      address2: null,
      city: 'Oviedo',
      state: 'Asturias',
      postcode: '33002',
      country: 'ES',
      phoneNumber: '+34.600000003',
      taxId: null,
      emails: { general: false, invoices: true, domains: false, products: false, support: false },
    });

    this.orders.push({
      orderId: 1201,
      orderNumber: '4815162342',
      clientId: 9001,
      date: this.day(-330),
      amountCents: 8950,
      paymentMethod: 'stripe',
      paymentStatus: 'Paid',
      status: 'Active',
      invoiceId: null,
      lines: [{ type: 'Hosting', relId: 5101, product: 'Hosting Web - Premium', domain: 'panaderia-espiga-demo.es', billingCycle: 'Annually', amountCents: 8950, status: 'Active' }],
    });
    // Un pedido pendiente de activar: el único que enseñan el Resumen y la lista de Pedidos.
    this.orders.push({
      orderId: 1202,
      orderNumber: '4815162399',
      clientId: 9001,
      date: this.day(-2),
      amountCents: 1485,
      paymentMethod: 'banktransfer',
      paymentStatus: 'Unpaid',
      status: 'Pending',
      invoiceId: null,
      lines: [{ type: 'Domain', relId: null, product: 'Registro de dominio', domain: 'espiga-obrador-demo.es', billingCycle: '1 año', amountCents: 1485, status: 'Pending' }],
    });

    const ticket = (t: Omit<MockTicket, 'attachmentsData' | 'departmentName'>) =>
      this.tickets.push({ ...t, departmentName: MOCK_DEPARTMENTS.find(d => d.departmentId === t.departmentId)?.name ?? null, attachmentsData: {} });
    ticket({
      ticketId: 701, tid: 'CLD-482913', clientId: 9001, departmentId: 1, subject: 'No me llegan los correos de la web', status: 'Answered', priority: 'Medium',
      date: this.dateTime(-3), lastReply: this.dateTime(-2), related: { kind: 'service', id: 5101 },
      messages: [
        { replyId: 7011, date: this.dateTime(-3), author: 'client', authorName: 'Lucía Martín Demo', message: 'Desde ayer el formulario de contacto no envía correos.', attachments: [] },
        { replyId: 7012, date: this.dateTime(-2), author: 'staff', authorName: 'Soporte Cloudin', message: 'Hola, Lucía. Hemos revisado el registro SPF del dominio y ya está corregido. ¿Puedes probar de nuevo?', attachments: [] },
      ],
    });
    ticket({
      ticketId: 702, tid: 'CLD-381244', clientId: 9001, departmentId: 2, subject: 'Factura con datos antiguos', status: 'Closed', priority: 'Low',
      date: this.dateTime(-60), lastReply: this.dateTime(-58), related: null,
      messages: [{ replyId: 7021, date: this.dateTime(-60), author: 'client', authorName: 'Lucía Martín Demo', message: 'La última factura salió con la dirección anterior.', attachments: [] }],
    });
    ticket({
      ticketId: 703, tid: 'CLD-990001', clientId: 9002, departmentId: 1, subject: 'Ticket de otro cliente', status: 'Open', priority: 'High',
      date: this.dateTime(-1), lastReply: this.dateTime(-1), related: null,
      messages: [{ replyId: 7031, date: this.dateTime(-1), author: 'client', authorName: 'Mario Otro Demo', message: 'Este ticket no debe verlo nadie más.', attachments: [] }],
    });

    // ── área «soporte»: más tickets de la demo (adjuntos y un mensaje con HTML que debe verse como texto) ──
    const PNG_1PX = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';
    const dept = (id: number) => MOCK_DEPARTMENTS.find(d => d.departmentId === id)?.name ?? null;
    this.tickets.push({
      ticketId: 704, tid: 'CLD-512077', clientId: 9001, departmentId: 1, departmentName: dept(1), subject: 'Error al pagar en la tienda <b>online</b>', status: 'Answered', priority: 'High',
      date: this.dateTime(-1), lastReply: this.dateTime(0), related: { kind: 'domain', id: 8101 },
      messages: [
        { replyId: 7041, date: this.dateTime(-1), author: 'client', authorName: 'Lucía Martín Demo', message: 'Al pagar sale <img src=x onerror="alert(1)"> y &lt;script&gt;alert(2)&lt;/script&gt;.\nLa página es https://panaderia-espiga-demo.es/tienda/ (os paso captura).', attachments: [] },
        { replyId: 7042, date: this.dateTime(0), author: 'staff', authorName: 'Soporte Cloudin', message: 'Hola, Lucía:<br />\n\nEra la caché del plugin de pagos. Te adjuntamos la captura de la configuración correcta.', attachments: [{ index: 0, filename: 'configuracion-pagos.png' }] },
      ],
      attachmentsData: { '7042:0': { filename: 'configuracion-pagos.png', dataBase64: PNG_1PX } },
    });
    this.tickets.push({
      ticketId: 705, tid: 'CLD-512090', clientId: 9001, departmentId: 3, departmentName: dept(3), subject: 'Presupuesto para una tienda nueva', status: 'Customer-Reply', priority: 'Medium',
      date: this.dateTime(-8), lastReply: this.dateTime(-7), related: null,
      messages: [
        { replyId: 7051, date: this.dateTime(-8), author: 'client', authorName: 'Lucía Martín Demo', message: 'Queremos una tienda con WooCommerce. Os adjunto el listado de productos.', attachments: [{ index: 0, filename: 'productos.txt' }] },
        { replyId: 7052, date: this.dateTime(-7), author: 'client', authorName: 'Lucía Martín Demo', message: '¿Pudisteis verlo?', attachments: [] },
      ],
      attachmentsData: { '7051:0': { filename: 'productos.txt', dataBase64: Buffer.from('Pan de masa madre\nRoscón\n', 'utf8').toString('base64') } },
    });
  }

  private serviceFrom(s: (typeof MOCK_SERVICES)[number]): Service {
    const product = MOCK_PRODUCTS.find(p => p.pid === s.pid)!;
    return {
      serviceId: s.serviceId,
      clientId: s.clientId,
      orderId: null,
      pid: s.pid,
      productName: product.name,
      groupName: product.group,
      domain: s.domain,
      status: s.status,
      registrationDate: this.day(s.dueInDays - 365),
      nextDueDate: this.day(s.dueInDays),
      billingCycle: s.cycle,
      recurringCents: Math.round(s.amount * 100),
      firstPaymentCents: Math.round(s.amount * 100),
      paymentMethod: 'stripe',
      paymentMethodName: 'Tarjeta de crédito o débito',
      serverId: s.server?.id ?? null,
      serverName: s.server?.name ?? null,
      serverHostname: s.server?.hostname ?? null,
      serverIp: s.server?.ip ?? null,
      dedicatedIp: s.dedicatedIp ?? null,
      assignedIps: [],
      username: s.username ?? null,
      suspensionReason: s.status === 'Suspended' ? 'Factura vencida' : null,
      usage: {
        diskMb: s.usage?.disk ?? null,
        diskLimitMb: s.usage?.diskLimit ?? null,
        bandwidthMb: s.usage?.bw ?? null,
        bandwidthLimitMb: s.usage?.bwLimit ?? null,
        updatedAt: s.usage ? this.day(-1) : null,
      },
      // Área «baremetal»: opciones y campos de los productos sin módulo (mock-data.ts).
      configOptions: (MOCK_SERVICE_CONFIG_OPTIONS[s.serviceId] ?? []).map(o => ({ ...o })),
      customFields: (MOCK_SERVICE_CUSTOM_FIELDS[s.serviceId] ?? []).map(f => ({ ...f })),
    };
  }

  private addInvoice(clientId: number, lines: InvoiceDetail['lines'], status: string, dateOffset: number, dueOffset: number, gateway: string): number {
    const invoiceId = this.id();
    const subtotal = lines.reduce((s, l) => s + l.amountCents, 0);
    const tax = Math.round(subtotal * 0.21);
    const total = subtotal + tax;
    this.invoices.push({
      invoiceId,
      invoiceNumber: `CLD-${this.now().getUTCFullYear()}-${String(invoiceId).slice(-5)}`,
      clientId,
      status,
      date: this.day(dateOffset),
      dueDate: this.day(status === 'Paid' ? dateOffset : dueOffset),
      datePaid: status === 'Paid' ? this.day(dateOffset) : null,
      subtotalCents: subtotal,
      taxCents: tax,
      creditCents: 0,
      totalCents: total,
      balanceCents: status === 'Paid' ? 0 : total,
      currencyCode: 'EUR',
      paymentMethod: gateway,
      notes: null,
      lines,
      transactions: [],
    });
    return invoiceId;
  }

  private domain(domainId: number, action: string): Domain {
    const d = this.domains.find(x => x.domainId === domainId);
    if (!d) throw notFound(action);
    return d;
  }

  private assertWrite(action: string): void {
    if (!this.writeEnabled) throw writesDisabled('whmcs', action);
  }

  private id(): number {
    this.nextId += 1;
    return this.nextId;
  }

  private day(offset: number): string {
    return new Date(this.now().getTime() + offset * DAY).toISOString().slice(0, 10);
  }

  private dateTime(offset: number): string {
    return new Date(this.now().getTime() + offset * DAY).toISOString().slice(0, 19).replace('T', ' ');
  }
}

function cents(value: number | null): number | null {
  return value === null ? null : Math.round(value * 100);
}

function notFound(action: string): ProviderError {
  return new ProviderError('Not Found', { provider: 'whmcs', action, kind: 'not_found' });
}

function definedOnly<T extends object>(input: T): Partial<T> {
  return Object.fromEntries(Object.entries(input).filter(([, v]) => v !== undefined)) as Partial<T>;
}
