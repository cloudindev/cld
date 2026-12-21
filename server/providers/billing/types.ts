/**
 * Billing: el puerto de WHMCS (libro de registro de clientes, servicios, dominios, facturas y tickets).
 *
 * Reglas del contrato (las cumplen el cliente HTTP y el simulado):
 *  - Los métodos se nombran por lo que necesita el panel; los nombres de acción de WHMCS solo viven en
 *    `http.ts` (y en el comentario de cada método, para buscarlos en la documentación).
 *  - El dinero va SIEMPRE en céntimos enteros (`…Cents`).
 *  - Nunca sale de aquí una contraseña de servicio, un hash de contraseña, un código EPP en una lista,
 *    ni un número de tarjeta. El código EPP solo sale de `requestDomainEpp`, para la acción sensible.
 *  - Todo método que escribe comprueba WHMCS_WRITE_ENABLED antes de llamar y, si está apagado, lanza
 *    `ProviderError` de tipo `writes_disabled` sin tocar WHMCS.
 *  - Ningún método comprueba la propiedad: eso lo hacen los guardas de `server/guards/ownership.ts`
 *    ANTES de llamar aquí. La credencial de WHMCS es de administrador y no limita nada por sí misma.
 *  - No hay borrados salvo los que el cliente puede hacer en su área de WHMCS (contacto, forma de pago).
 */

// ─── comunes ─────────────────────────────────────────────────────────────────

export type BillingCycle =
  | 'free'
  | 'onetime'
  | 'monthly'
  | 'quarterly'
  | 'semiannually'
  | 'annually'
  | 'biennially'
  | 'triennially';

export interface Money {
  cents: number;
  currency: string;
}

// ─── acceso ──────────────────────────────────────────────────────────────────

/** Resultado de `ValidateLogin`. El hash de contraseña que devuelve WHMCS se descarta en el adaptador. */
export interface ValidatedLogin {
  /** Id de usuario de WHMCS 8 (`userid`). */
  userId: number;
  /** El usuario tiene 2FA activo en WHMCS (informativo: el 2FA del panel es el propio). */
  twoFactorEnabled: boolean;
}

/** Cliente al que un usuario de WHMCS tiene acceso. */
export interface UserClientLink {
  clientId: number;
  isOwner: boolean;
}

export type SsoDestination =
  | 'clientarea:homepage'
  | 'clientarea:profile'
  | 'clientarea:billing_info'
  | 'clientarea:invoices'
  | 'clientarea:product_details'
  | 'clientarea:domain_details'
  | 'clientarea:submit_ticket'
  | 'clientarea:tickets'
  | 'sso:custom_redirect';

// ─── clientes y contactos ────────────────────────────────────────────────────

export interface ClientAddress {
  firstName: string;
  lastName: string;
  companyName: string | null;
  email: string;
  address1: string;
  address2: string | null;
  city: string;
  state: string;
  postcode: string;
  /** ISO 3166-1 alfa-2. */
  country: string;
  phoneNumber: string | null;
  /** NIF/CIF/VAT (campo `tax_id` de WHMCS). */
  taxId: string | null;
}

export interface ClientDetails extends ClientAddress {
  clientId: number;
  status: string;
  currencyCode: string;
  language: string | null;
  /** Saldo a favor (crédito) en céntimos. */
  creditCents: number;
  defaultGateway: string | null;
  /** Fecha de alta (AAAA-MM-DD). */
  createdAt: string | null;
  emailOptOut: boolean;
  /** Contadores de `GetClientsDetails&stats=true`. Null si WHMCS no los envía. */
  stats: {
    unpaidInvoices: number;
    unpaidCents: number;
    overdueInvoices: number;
    overdueCents: number;
    activeServices: number;
    activeDomains: number;
    activeTickets: number;
  } | null;
}

export interface NewClientInput extends ClientAddress {
  /** Contraseña del usuario de WHMCS que se crea con el cliente. Nunca se registra en logs. */
  password: string;
  language?: string;
  clientIp?: string;
  marketingOptIn?: boolean;
}

export type UpdateClientInput = Partial<Omit<ClientAddress, 'email'>> & {
  email?: string;
  language?: string;
  emailOptOut?: boolean;
  defaultGateway?: string;
};

export interface ContactPreferences {
  general: boolean;
  invoices: boolean;
  domains: boolean;
  products: boolean;
  support: boolean;
}

export interface Contact extends ClientAddress {
  contactId: number;
  clientId: number;
  emails: ContactPreferences;
}

export type ContactInput = ClientAddress & { emails?: Partial<ContactPreferences> };

// ─── facturas, saldo y movimientos ───────────────────────────────────────────

export type InvoiceStatus = 'Draft' | 'Unpaid' | 'Paid' | 'Cancelled' | 'Refunded' | 'Collections' | 'Payment Pending';

export interface InvoiceSummary {
  invoiceId: number;
  invoiceNumber: string | null;
  clientId: number;
  status: string;
  date: string | null;
  dueDate: string | null;
  datePaid: string | null;
  subtotalCents: number;
  taxCents: number;
  creditCents: number;
  totalCents: number;
  /** Pendiente de pago (WHMCS: `balance`). */
  balanceCents: number;
  currencyCode: string | null;
  paymentMethod: string | null;
}

export interface InvoiceLine {
  id: number | null;
  type: string | null;
  relId: number | null;
  description: string;
  amountCents: number;
  taxed: boolean;
}

export interface InvoiceTransaction {
  transactionId: string;
  date: string | null;
  gateway: string | null;
  amountCents: number;
}

export interface InvoiceDetail extends InvoiceSummary {
  lines: InvoiceLine[];
  transactions: InvoiceTransaction[];
  notes: string | null;
}

export interface ListInvoicesFilter {
  status?: InvoiceStatus;
  limit?: number;
  offset?: number;
}

export interface CreditEntry {
  creditId: number;
  date: string | null;
  description: string;
  amountCents: number;
  relInvoiceId: number | null;
}

export interface Transaction {
  id: number;
  invoiceId: number | null;
  date: string | null;
  gateway: string | null;
  description: string;
  amountInCents: number;
  amountOutCents: number;
  feesCents: number;
}

// ─── formas de pago ──────────────────────────────────────────────────────────

/** Forma de pago guardada. Nunca lleva el número completo: solo los últimos dígitos. */
export interface PayMethod {
  payMethodId: number;
  clientId: number;
  type: 'card' | 'bank_account' | 'remote_card' | 'remote_bank';
  description: string;
  gateway: string | null;
  /** Últimos 4 dígitos de la tarjeta o de la cuenta. */
  lastFour: string | null;
  /** MM/AA. */
  expiry: string | null;
  cardType: string | null;
  isDefault: boolean;
}

/** Alta de forma de pago: SIEMPRE con un token de la pasarela, nunca un PAN en claro. */
export type NewPayMethodInput =
  | { type: 'remote_card'; gateway: string; remoteToken: string; description?: string; setDefault?: boolean }
  | {
      type: 'bank_account';
      accountHolder: string;
      bankName: string;
      /** IBAN validado (formato y dígito de control) antes de llegar aquí. */
      iban: string;
      description?: string;
      setDefault?: boolean;
    };

/** Pasarela activa en WHMCS (`GetPaymentMethods`): stripe, banktransfer, directdebit… */
export interface PaymentGateway {
  module: string;
  displayName: string;
}

/**
 * Pago ya cobrado fuera de WHMCS (p. ej. un PaymentIntent de Stripe) que se registra en la factura con
 * `AddInvoicePayment`. Área «cuenta».
 */
export interface InvoicePaymentRecord {
  invoiceId: number;
  /** Id de la transacción en la pasarela (`pi_…`). WHMCS lo guarda como `transid`. */
  transactionId: string;
  /** Pasarela en formato de sistema de WHMCS (`stripe`). */
  gateway: string;
  amountCents: number;
  feesCents?: number;
  /** `AAAA-MM-DD hh:mm:ss`. */
  date: string;
}

// ─── catálogo y pedidos ──────────────────────────────────────────────────────

export interface ProductPricing {
  currency: string;
  prefix: string;
  suffix: string;
  /** Céntimos por ciclo; null = ciclo no disponible (WHMCS usa -1). */
  cycles: Partial<Record<BillingCycle, number | null>>;
  setupFees: Partial<Record<BillingCycle, number | null>>;
}

export interface CatalogProduct {
  pid: number;
  gid: number;
  name: string;
  /** `hostingaccount` | `reselleraccount` | `server` | `other` */
  type: string;
  /** Módulo de aprovisionamiento (`plesk`, `licensing`…) o null si es manual. */
  module: string | null;
  description: string;
  payType: string;
  pricing: ProductPricing | null;
}

export interface OrderLine {
  type: string;
  relId: number | null;
  product: string;
  domain: string | null;
  billingCycle: string | null;
  amountCents: number;
  status: string | null;
}

export interface Order {
  orderId: number;
  orderNumber: string | null;
  clientId: number;
  date: string | null;
  amountCents: number;
  paymentMethod: string | null;
  paymentStatus: string | null;
  status: string;
  invoiceId: number | null;
  lines: OrderLine[];
}

export interface NewOrderInput {
  clientId: number;
  paymentMethod: string;
  products?: {
    pid: number;
    billingCycle: BillingCycle;
    domain?: string;
    /** Id de opción configurable → id de valor (o cantidad). */
    configOptions?: Record<number, string | number>;
    customFields?: Record<number, string | number>;
  }[];
  domains?: {
    domain: string;
    type: 'register' | 'transfer';
    years: number;
    eppCode?: string;
    idProtection?: boolean;
    nameservers?: string[];
  }[];
  promoCode?: string;
  clientIp?: string;
}

export interface NewOrderResult {
  orderId: number;
  invoiceId: number | null;
  serviceIds: number[];
  domainIds: number[];
}

export interface TldPrice {
  tld: string;
  /** Céntimos por año para 1 año; null si no se ofrece. */
  registerCents: number | null;
  transferCents: number | null;
  renewCents: number | null;
  currency: string;
}

// ─── servicios ───────────────────────────────────────────────────────────────

export interface ServiceUsage {
  diskMb: number | null;
  diskLimitMb: number | null;
  bandwidthMb: number | null;
  bandwidthLimitMb: number | null;
  updatedAt: string | null;
}

/** Servicio contratado (`GetClientsProducts`). SIN contraseña: el adaptador la elimina siempre. */
export interface Service {
  serviceId: number;
  clientId: number;
  orderId: number | null;
  pid: number;
  productName: string;
  groupName: string;
  domain: string | null;
  status: string;
  registrationDate: string | null;
  nextDueDate: string | null;
  billingCycle: string | null;
  recurringCents: number;
  firstPaymentCents: number;
  paymentMethod: string | null;
  paymentMethodName: string | null;
  serverId: number | null;
  serverName: string | null;
  serverHostname: string | null;
  serverIp: string | null;
  dedicatedIp: string | null;
  assignedIps: string[];
  /** Usuario del panel/FTP en el servidor. NUNCA su contraseña. */
  username: string | null;
  suspensionReason: string | null;
  usage: ServiceUsage;
  configOptions: { option: string; value: string }[];
  customFields: { name: string; value: string }[];
}

export interface ServiceAddon {
  addonId: number;
  serviceId: number;
  name: string;
  status: string;
  nextDueDate: string | null;
  billingCycle: string | null;
  recurringCents: number;
}

export interface UpgradeQuote {
  /** Precio a pagar ahora (prorrateado) en céntimos. */
  priceCents: number;
  newRecurringCents: number | null;
  daysUntilRenewal: number | null;
  description: string;
}

export interface UpgradeInput {
  serviceId: number;
  type: 'product' | 'configoptions';
  newProductId?: number;
  newBillingCycle?: BillingCycle;
  configOptions?: Record<number, string | number>;
  paymentMethod: string;
}

export type CancellationType = 'Immediate' | 'End of Billing Period';

// ─── soporte ─────────────────────────────────────────────────────────────────

export interface SupportDepartment {
  departmentId: number;
  name: string;
}

export interface TicketSummary {
  ticketId: number;
  /** Número visible (`tid`), p. ej. `CLD-482913`. */
  tid: string;
  clientId: number;
  departmentId: number;
  departmentName: string | null;
  subject: string;
  status: string;
  priority: string;
  lastReply: string | null;
  date: string | null;
  /** Servicio o dominio asociado (`service` de WHMCS: `S123` o `D45`). */
  related: { kind: 'service' | 'domain'; id: number } | null;
}

export interface TicketAttachmentRef {
  /** Índice del adjunto dentro del mensaje (para `GetTicketAttachment`). */
  index: number;
  filename: string;
}

export interface TicketMessage {
  replyId: number;
  date: string | null;
  /** `client` si lo escribió el cliente, `staff` si lo escribió Cloudin. */
  author: 'client' | 'staff';
  authorName: string;
  message: string;
  attachments: TicketAttachmentRef[];
}

export interface TicketDetail extends TicketSummary {
  messages: TicketMessage[];
}

export interface TicketAttachmentUpload {
  name: string;
  /** Contenido en base64. Tamaño y tipo ya validados antes de llegar aquí. */
  dataBase64: string;
}

export interface OpenTicketInput {
  clientId: number;
  departmentId: number;
  subject: string;
  message: string;
  priority: 'Low' | 'Medium' | 'High';
  related?: { kind: 'service' | 'domain'; id: number };
  attachments?: TicketAttachmentUpload[];
}

export interface TicketReplyInput {
  ticketId: number;
  clientId: number;
  message: string;
  attachments?: TicketAttachmentUpload[];
}

export interface TicketAttachment {
  filename: string;
  dataBase64: string;
}

export interface TicketCounts {
  open: number;
  answered: number;
  customerReply: number;
  closed: number;
}

// ─── dominios ────────────────────────────────────────────────────────────────

export interface Domain {
  domainId: number;
  clientId: number;
  domain: string;
  status: string;
  registrationDate: string | null;
  expiryDate: string | null;
  nextDueDate: string | null;
  recurringCents: number;
  registrationPeriod: number | null;
  /** `Register` | `Transfer` */
  registrationType: string | null;
  /** Módulo de registrador en WHMCS (`dinahosting`, `dondominio`…) o null si no tiene. */
  registrar: string | null;
  autoRenew: boolean;
  dnsManagement: boolean;
  emailForwarding: boolean;
  idProtection: boolean;
  /** Servidores DNS guardados en WHMCS (pueden no coincidir con los reales). */
  nameservers: string[];
  paymentMethod: string | null;
}

export interface DomainWhoisContact {
  firstName: string;
  lastName: string;
  companyName: string | null;
  email: string;
  address1: string;
  address2: string | null;
  city: string;
  state: string;
  postcode: string;
  country: string;
  phoneNumber: string;
}

export type DomainContactRole = 'Registrant' | 'Admin' | 'Tech' | 'Billing';

export type DomainWhoisInfo = Partial<Record<DomainContactRole, DomainWhoisContact>>;

export interface DomainAvailability {
  domain: string;
  /** `available` | `unavailable` | `unknown` (WHMCS no pudo consultar). */
  status: 'available' | 'unavailable' | 'unknown';
}

// ─── el puerto ───────────────────────────────────────────────────────────────

export interface Billing {
  /** `whmcs` o `mock`: la cuenta local guarda de dónde sale para no mezclar modos. */
  readonly source: 'whmcs' | 'mock';
  /** ¿Están permitidas las escrituras? (WHMCS_WRITE_ENABLED, o siempre en el simulado). */
  readonly writeEnabled: boolean;
  /** ¿Se pueden abrir, responder y cerrar tickets? Con todas las escrituras, o solo con WHMCS_TICKETS_WRITE_ENABLED. */
  readonly ticketWritesEnabled: boolean;

  // acceso
  /** `ValidateLogin`. Devuelve null si el email o la contraseña no son correctos. */
  validateLogin(email: string, password: string): Promise<ValidatedLogin | null>;
  /** `GetUsers` (con respaldo `GetClients` por email): clientes a los que el usuario tiene acceso. */
  clientsForUser(input: { userId: number; email: string }): Promise<UserClientLink[]>;
  /** `ResetPassword`: WHMCS envía su email de restablecimiento. Escritura. */
  sendPasswordReset(email: string): Promise<void>;
  /** `CreateSsoToken`: acceso de un solo uso al área de WHMCS (p. ej. para pagar una factura). */
  createSsoToken(input: { clientId: number; userId?: number; destination: SsoDestination; serviceId?: number; domainId?: number; redirectPath?: string }): Promise<{ redirectUrl: string }>;

  // clientes
  /** `AddClient` (con su usuario propietario). Escritura. */
  addClient(input: NewClientInput): Promise<{ clientId: number; userId: number | null }>;
  /** `GetClients` por email exacto. Para el alta: comprobar que no existe ya. */
  findClientIdByEmail(email: string): Promise<number | null>;
  /** `GetClientsDetails&stats=true`. */
  getClientDetails(clientId: number): Promise<ClientDetails>;
  /** `UpdateClient`. Escritura. */
  updateClient(clientId: number, input: UpdateClientInput): Promise<void>;
  /** `GetContacts`. */
  listContacts(clientId: number): Promise<Contact[]>;
  /** `AddContact`. Escritura. */
  addContact(clientId: number, input: ContactInput): Promise<{ contactId: number }>;
  /** `UpdateContact`. Escritura. */
  updateContact(contactId: number, input: Partial<ContactInput>): Promise<void>;
  /** `DeleteContact`. Escritura. */
  deleteContact(contactId: number): Promise<void>;

  // facturas y saldo
  /** `GetInvoices`. */
  listInvoices(clientId: number, filter?: ListInvoicesFilter): Promise<{ total: number; invoices: InvoiceSummary[] }>;
  /** `GetInvoice`. Incluye `clientId` para que el guarda compruebe la propiedad. */
  getInvoice(invoiceId: number): Promise<InvoiceDetail | null>;
  /** `GetCredits`. */
  listCredits(clientId: number): Promise<CreditEntry[]>;
  /** `GetTransactions`. */
  listTransactions(clientId: number): Promise<Transaction[]>;
  /** `ApplyCredit`. Escritura. */
  applyCredit(invoiceId: number, amountCents: number): Promise<void>;

  // formas de pago
  /** `GetPayMethods`. */
  listPayMethods(clientId: number): Promise<PayMethod[]>;
  /** `AddPayMethod`. Escritura. */
  addPayMethod(clientId: number, input: NewPayMethodInput): Promise<{ payMethodId: number }>;
  /** `UpdatePayMethod` (solo marcar como predeterminada o cambiar la descripción). Escritura. */
  updatePayMethod(clientId: number, payMethodId: number, input: { setDefault?: boolean; description?: string }): Promise<void>;
  /** `DeletePayMethod`. Escritura. */
  deletePayMethod(clientId: number, payMethodId: number): Promise<void>;
  /** `GetPaymentMethods`: pasarelas activas. */
  listPaymentGateways(): Promise<PaymentGateway[]>;
  /** `CapturePayment`: cobra la factura con la forma de pago guardada (la predeterminada del cliente). Escritura (área «cuenta»). */
  capturePayment(invoiceId: number): Promise<void>;
  /** `AddInvoicePayment`: registra un pago ya cobrado fuera de WHMCS (Stripe). Escritura; nunca se reintenta (área «cuenta»). */
  addInvoicePayment(input: InvoicePaymentRecord): Promise<void>;

  // catálogo y pedidos
  /** `GetProducts` (todo el catálogo, o los pid indicados). */
  listProducts(filter?: { pids?: readonly number[]; gid?: number }): Promise<CatalogProduct[]>;
  /** `GetTLDPricing`. */
  listTldPricing(currencyId?: number): Promise<TldPrice[]>;
  /** `GetOrders`. */
  listOrders(clientId: number, filter?: { limit?: number; offset?: number }): Promise<{ total: number; orders: Order[] }>;
  /** `AddOrder`. Escritura. Nunca se reintenta. */
  addOrder(input: NewOrderInput): Promise<NewOrderResult>;

  // servicios
  /** `GetClientsProducts` (todas las páginas). Sin contraseñas. */
  listServices(clientId: number): Promise<Service[]>;
  /** `GetClientsAddons`. */
  listAddons(clientId: number): Promise<ServiceAddon[]>;
  /** `UpgradeProduct&calconly=true`. Solo calcula: no escribe. */
  quoteUpgrade(input: UpgradeInput): Promise<UpgradeQuote>;
  /** `UpgradeProduct`. Escritura (genera pedido y factura). */
  upgradeService(input: UpgradeInput): Promise<{ orderId: number; invoiceId: number | null }>;
  /** `ModuleChangePw`. Escritura. La contraseña nunca se registra. */
  changeServicePassword(serviceId: number, newPassword: string): Promise<void>;
  /** `AddCancelRequest`. Escritura. */
  requestCancellation(serviceId: number, input: { type: CancellationType; reason: string }): Promise<void>;

  // soporte
  /** `GetSupportDepartments`. */
  listDepartments(): Promise<SupportDepartment[]>;
  /** `GetTickets`. */
  listTickets(clientId: number, filter?: { status?: string; limit?: number; offset?: number }): Promise<{ total: number; tickets: TicketSummary[] }>;
  /** `GetTicket`. Incluye `clientId` para el guarda. */
  getTicket(ticketId: number): Promise<TicketDetail | null>;
  /** `GetTicketCounts` del cliente (calculado con `GetTickets` si hace falta). */
  ticketCounts(clientId: number): Promise<TicketCounts>;
  /** `OpenTicket`. Escritura. */
  openTicket(input: OpenTicketInput): Promise<{ ticketId: number; tid: string }>;
  /** `AddTicketReply`. Escritura. */
  replyTicket(input: TicketReplyInput): Promise<void>;
  /** `UpdateTicket&status=Closed`. Escritura. */
  closeTicket(ticketId: number): Promise<void>;
  /** `GetTicketAttachment`. */
  getTicketAttachment(input: { ticketId: number; replyId: number; type: 'ticket' | 'reply'; index: number }): Promise<TicketAttachment>;

  // dominios
  /** `GetClientsDomains` (todas las páginas). */
  listDomains(clientId: number): Promise<Domain[]>;
  /** `UpdateClientDomain` (renovación automática). Escritura. */
  setDomainAutoRenew(domainId: number, autoRenew: boolean): Promise<void>;
  /** `DomainRenew`. Escritura (genera factura). */
  renewDomain(domainId: number, years: number): Promise<{ invoiceId: number | null }>;
  /** `DomainWhois`: disponibilidad. */
  checkDomainAvailability(domain: string): Promise<DomainAvailability>;
  /** `DomainGetNameservers` (vía módulo de registrador de WHMCS). */
  getDomainNameservers(domainId: number): Promise<string[]>;
  /** `DomainUpdateNameservers`. Escritura. */
  updateDomainNameservers(domainId: number, nameservers: string[]): Promise<void>;
  /** `DomainGetLockingStatus`. */
  getDomainLock(domainId: number): Promise<boolean | null>;
  /** `DomainUpdateLockingStatus`. Escritura. */
  setDomainLock(domainId: number, locked: boolean): Promise<void>;
  /** `DomainRequestEPP`. Escritura (el registrador lo envía o lo devuelve). Acción sensible. */
  requestDomainEpp(domainId: number): Promise<{ eppCode: string | null }>;
  /** `DomainGetWhoisInfo`. */
  getDomainWhois(domainId: number): Promise<DomainWhoisInfo>;
  /** `DomainUpdateWhoisInfo`. Escritura. */
  updateDomainWhois(domainId: number, info: DomainWhoisInfo): Promise<void>;
  /** `DomainToggleIdProtect`. Escritura. */
  setDomainIdProtection(domainId: number, enabled: boolean): Promise<void>;

  // compra (área «compra», 2026-12-19)
  /**
   * `UpdateClientDomain&registrar=…`: fija el módulo de registrador de un dominio recién pedido (los
   * registros y transferencias nuevos van por DonDominio). Escritura.
   */
  setDomainRegistrar(domainId: number, registrar: string): Promise<void>;
  /**
   * `AddInvoicePayment`: apunta en WHMCS un pago ya cobrado por la pasarela (p. ej. un PaymentIntent de
   * Stripe confirmado). El importe sale de la pasarela, nunca del navegador. Escritura; nunca se reintenta.
   */
  recordInvoicePayment(input: RecordInvoicePaymentInput): Promise<void>;
}

/** Pago cobrado fuera de WHMCS que se apunta en una factura (`AddInvoicePayment`). */
export interface RecordInvoicePaymentInput {
  invoiceId: number;
  /** Id de la operación en la pasarela (`pi_…`). WHMCS no admite dos pagos con el mismo id. */
  transactionId: string;
  amountCents: number;
  /** Módulo de la pasarela en WHMCS (`stripe`). */
  gateway: string;
}
