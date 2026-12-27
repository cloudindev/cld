/**
 * Datos de demostración del WHMCS simulado. TODO ES FICTICIO: personas, empresas, NIF, dominios y
 * direcciones inventados (dominios con TLD reales pero nombres «-demo», emails en `.test`, que es un
 * dominio reservado). Solo se usan con USE_MOCK_PROVIDERS / MOCK_WHMCS.
 *
 * Las fechas son relativas a «hoy» para que el panel se vea vivo (vencimientos próximos, facturas
 * vencidas…). Las pruebas que necesitan valores exactos inyectan el reloj.
 */

export const DEMO_PASSWORD = 'Cloudin-Demo-2026';

export const DEMO_USERS = [
  { userId: 7001, email: 'demo@cloudin.test', clientIds: [9001] },
  { userId: 7002, email: 'otro@cloudin.test', clientIds: [9002] },
] as const;

/** Productos del catálogo simulado: mismos pid/gid/grupos que el WHMCS real de Cloudin. */
export const MOCK_PRODUCTS = [
  // Catálogo nuevo (2026-12-27): los que se ven y se venden en la web (PLAN_IDS de lib/whmcs.ts)
  { pid: 297, gid: 21, group: 'Hosting', name: 'Correo', type: 'hostingaccount', module: 'plesk', monthly: 2.5, annually: 30.0 },
  { pid: 298, gid: 21, group: 'Hosting', name: 'S', type: 'hostingaccount', module: 'plesk', monthly: 7.99, annually: 95.88 },
  { pid: 299, gid: 21, group: 'Hosting', name: 'M', type: 'hostingaccount', module: 'plesk', monthly: 16.99, annually: 203.88 },
  { pid: 300, gid: 21, group: 'Hosting', name: 'L', type: 'hostingaccount', module: 'plesk', monthly: 23.99, annually: 287.88 },
  { pid: 301, gid: 22, group: 'VPS', name: 'S', type: 'server', module: 'autorelease', monthly: 8.98, annually: 107.76 },
  { pid: 302, gid: 22, group: 'VPS', name: 'M', type: 'server', module: 'autorelease', monthly: 15.98, annually: 191.76 },
  { pid: 303, gid: 22, group: 'VPS', name: 'L', type: 'server', module: 'autorelease', monthly: 21.98, annually: 263.76 },
  { pid: 304, gid: 22, group: 'VPS', name: 'XL', type: 'server', module: 'autorelease', monthly: 41.98, annually: 503.76 },
  // Catálogo anterior: lo siguen teniendo los servicios de la demo
  { pid: 1, gid: 1, group: 'Hosting Web', name: 'Starter', type: 'hostingaccount', module: 'plesk', monthly: 4.95, annually: 49.5 },
  { pid: 2, gid: 1, group: 'Hosting Web', name: 'Premium', type: 'hostingaccount', module: 'plesk', monthly: 8.95, annually: 89.5 },
  { pid: 3, gid: 1, group: 'Hosting Web', name: 'Empresarial', type: 'hostingaccount', module: 'plesk', monthly: 14.95, annually: 149.5 },
  { pid: 284, gid: 1, group: 'Hosting Web', name: 'Business', type: 'hostingaccount', module: 'plesk', monthly: 24.95, annually: 249.5 },
  { pid: 39, gid: 11, group: 'Correo', name: 'Correo Premium', type: 'hostingaccount', module: 'plesk', monthly: 3.99, annually: 39.9 },
  { pid: 14, gid: 5, group: 'Servidores VPS', name: 'CVPS 1', type: 'server', module: 'plesk', monthly: 29.0, annually: 290.0 },
  { pid: 85, gid: 5, group: 'Servidores VPS', name: 'VPS KVM Starter Int.', type: 'server', module: null, monthly: 12.0, annually: 120.0 },
  { pid: 63, gid: 14, group: 'Servidores Bare Metal Cloud', name: 'Servidor dedicado Starter', type: 'hostingaccount', module: null, monthly: 89.0, annually: 890.0 },
  { pid: 64, gid: 14, group: 'Servidores Bare Metal Cloud', name: 'IP adicional', type: 'other', module: null, monthly: 3.0, annually: 30.0 },
  { pid: 86, gid: 14, group: 'Servidores Bare Metal Cloud', name: 'Snapshot Int.', type: 'other', module: null, monthly: 2.0, annually: 20.0 },
  { pid: 88, gid: 18, group: 'Addons Bare Metal Server', name: 'Licencia Plesk Dominios ilimitados Int.', type: 'other', module: null, monthly: 19.0, annually: 190.0 },
  { pid: 272, gid: 20, group: 'Licencias plugins Wordpress', name: 'Licencia anual Elementor Pro Wordpress Plugin Promo', type: 'other', module: 'licensing', monthly: null, annually: 59.0 },
  { pid: 281, gid: 15, group: 'The Squads', name: 'Plan SEO 10 palabras Basic', type: 'other', module: null, monthly: 149.0, annually: null },
  { pid: 16, gid: 6, group: 'Wordpress Addons', name: 'Securización Wordpress y actualización permanente', type: 'other', module: null, monthly: 9.95, annually: 99.5 },
] as const;

export interface MockClientSeed {
  clientId: number;
  firstName: string;
  lastName: string;
  companyName: string | null;
  email: string;
  address1: string;
  city: string;
  state: string;
  postcode: string;
  country: string;
  phoneNumber: string;
  taxId: string;
  creditCents: number;
}

export const MOCK_CLIENTS: readonly MockClientSeed[] = [
  {
    clientId: 9001,
    firstName: 'Lucía',
    lastName: 'Martín Demo',
    companyName: 'Panadería La Espiga Demo S.L.',
    email: 'demo@cloudin.test',
    address1: 'Calle Inventada 12, bajo',
    city: 'Oviedo',
    state: 'Asturias',
    postcode: '33001',
    country: 'ES',
    phoneNumber: '+34.600000001',
    taxId: 'B00000001',
    creditCents: 1500,
  },
  {
    clientId: 9002,
    firstName: 'Mario',
    lastName: 'Otro Demo',
    companyName: null,
    email: 'otro@cloudin.test',
    address1: 'Avenida Ficticia 3',
    city: 'Gijón',
    state: 'Asturias',
    postcode: '33201',
    country: 'ES',
    phoneNumber: '+34.600000002',
    taxId: '00000002T',
    creditCents: 0,
  },
];

/** Servicios: [clientId, serviceId, pid, dominio, estado, ciclo, importe, díasHastaVencimiento, servidor] */
export const MOCK_SERVICES: readonly {
  clientId: number;
  serviceId: number;
  pid: number;
  domain: string | null;
  status: string;
  cycle: string;
  amount: number;
  dueInDays: number;
  server: { id: number; name: string; hostname: string; ip: string } | null;
  username?: string;
  dedicatedIp?: string;
  usage?: { disk: number; diskLimit: number; bw: number; bwLimit: number };
}[] = [
  { clientId: 9001, serviceId: 5101, pid: 2, domain: 'panaderia-espiga-demo.es', status: 'Active', cycle: 'Annually', amount: 89.5, dueInDays: 42, server: { id: 3, name: 'Plesk 03', hostname: 's3.cloudinhosting.com', ip: '192.0.2.13' }, username: 'espigademo', usage: { disk: 1840, diskLimit: 20480, bw: 5120, bwLimit: 0 } },
  { clientId: 9001, serviceId: 5102, pid: 1, domain: 'blog-espiga-demo.com', status: 'Active', cycle: 'Monthly', amount: 4.95, dueInDays: 9, server: { id: 2, name: 'Plesk 02', hostname: 's2.cloudinhosting.com', ip: '192.0.2.12' }, username: 'blogespiga', usage: { disk: 320, diskLimit: 5120, bw: 900, bwLimit: 0 } },
  { clientId: 9001, serviceId: 5103, pid: 39, domain: 'espiga-demo.net', status: 'Active', cycle: 'Annually', amount: 39.9, dueInDays: 120, server: { id: 3, name: 'Plesk 03', hostname: 's3.cloudinhosting.com', ip: '192.0.2.13' }, username: 'correoespiga' },
  { clientId: 9001, serviceId: 5201, pid: 14, domain: 'vps1.espiga-demo.es', status: 'Active', cycle: 'Monthly', amount: 29, dueInDays: 17, server: { id: 6, name: 'Plesk VPS', hostname: 'vps1.espiga-demo.es', ip: '192.0.2.50' }, dedicatedIp: '192.0.2.50' },
  { clientId: 9001, serviceId: 5202, pid: 85, domain: 'kvm.espiga-demo.es', status: 'Active', cycle: 'Monthly', amount: 12, dueInDays: 17, server: null, dedicatedIp: '198.51.100.20' },
  { clientId: 9001, serviceId: 5203, pid: 63, domain: 'dedicado.espiga-demo.es', status: 'Suspended', cycle: 'Monthly', amount: 89, dueInDays: -6, server: null, dedicatedIp: '198.51.100.40' },
  { clientId: 9001, serviceId: 5204, pid: 64, domain: null, status: 'Active', cycle: 'Monthly', amount: 3, dueInDays: 17, server: null, dedicatedIp: '198.51.100.41' },
  { clientId: 9001, serviceId: 5205, pid: 88, domain: 'vps1.espiga-demo.es', status: 'Active', cycle: 'Monthly', amount: 19, dueInDays: 17, server: null },
  { clientId: 9001, serviceId: 5301, pid: 281, domain: 'panaderia-espiga-demo.es', status: 'Active', cycle: 'Monthly', amount: 149, dueInDays: 11, server: null },
  { clientId: 9001, serviceId: 5302, pid: 16, domain: 'panaderia-espiga-demo.es', status: 'Active', cycle: 'Annually', amount: 99.5, dueInDays: 200, server: null },
  { clientId: 9001, serviceId: 5303, pid: 272, domain: null, status: 'Cancelled', cycle: 'Annually', amount: 59, dueInDays: -90, server: null },
  { clientId: 9002, serviceId: 6101, pid: 3, domain: 'taller-otro-demo.es', status: 'Active', cycle: 'Annually', amount: 149.5, dueInDays: 60, server: { id: 1, name: 'Plesk 01', hostname: 's1.cloudinhosting.com', ip: '192.0.2.11' }, username: 'tallerotro' },
];

/** Dominios: registrador y servidores DNS pensados para cubrir los cuatro casos del panel. */
export const MOCK_DOMAINS: readonly {
  clientId: number;
  domainId: number;
  domain: string;
  status: string;
  registrar: string | null;
  nameservers: string[];
  expiresInDays: number;
  amount: number;
  autoRenew: boolean;
}[] = [
  { clientId: 9001, domainId: 8101, domain: 'panaderia-espiga-demo.es', status: 'Active', registrar: 'dondominio', nameservers: ['ns1.cloudinhosting.com', 'ns2.cloudinhosting.com'], expiresInDays: 42, amount: 9.95, autoRenew: true },
  { clientId: 9001, domainId: 8102, domain: 'blog-espiga-demo.com', status: 'Active', registrar: 'dinahosting', nameservers: ['ns.dinahosting.com', 'ns2.dinahosting.com'], expiresInDays: 25, amount: 13.95, autoRenew: true },
  { clientId: 9001, domainId: 8103, domain: 'espiga-demo.net', status: 'Active', registrar: null, nameservers: ['ns1.cloudinhosting.com', 'ns2.cloudinhosting.com'], expiresInDays: 150, amount: 14.95, autoRenew: false },
  { clientId: 9001, domainId: 8104, domain: 'espiga-demo.org', status: 'Active', registrar: null, nameservers: ['ana.ns.cloudflare.com', 'bob.ns.cloudflare.com'], expiresInDays: 300, amount: 14.95, autoRenew: true },
  { clientId: 9001, domainId: 8105, domain: 'espiga-antigua-demo.es', status: 'Expired', registrar: 'dondominio', nameservers: ['dns1.dondominio.com', 'dns2.dondominio.com'], expiresInDays: -20, amount: 9.95, autoRenew: false },
  { clientId: 9002, domainId: 8201, domain: 'taller-otro-demo.es', status: 'Active', registrar: 'dondominio', nameservers: ['ns1.cloudinhosting.com', 'ns2.cloudinhosting.com'], expiresInDays: 60, amount: 9.95, autoRenew: true },
];

export const MOCK_DEPARTMENTS = [
  { departmentId: 1, name: 'Soporte técnico' },
  { departmentId: 2, name: 'Facturación' },
  { departmentId: 3, name: 'Comercial' },
] as const;

// ─── área «baremetal» (añadido el 2026-12-19) ─────────────────────────────────

/**
 * Opciones configurables y campos personalizados de los servicios de Bare Metal de la demo, como los guarda
 * WHMCS en los productos sin módulo. El «Contraseña root» es FICTICIO y está para comprobar que el panel
 * nunca enseña un campo con nombre de secreto (server/baremetal/specs.ts y tests/e2e/baremetal.spec.ts).
 */
export const MOCK_SERVICE_CONFIG_OPTIONS: Readonly<Record<number, readonly { option: string; value: string }[]>> = {
  5201: [
    { option: 'vCPU', value: '2' },
    { option: 'Memoria RAM', value: '4 GB' },
    { option: 'Disco SSD', value: '80 GB NVMe' },
    { option: 'Sistema operativo', value: 'AlmaLinux 9 + Plesk Obsidian' },
  ],
  5202: [
    { option: 'vCPU', value: '2' },
    { option: 'Memoria RAM', value: '4 GB' },
    { option: 'Disco', value: '80 GB NVMe' },
    { option: 'Ubicación', value: 'Madrid' },
  ],
  5203: [
    { option: 'Procesador', value: 'Intel Xeon E-2388G · 8 núcleos' },
    { option: 'Memoria RAM', value: '32 GB ECC' },
    { option: 'Almacenamiento', value: '2 × 960 GB SSD (RAID 1)' },
    { option: 'Ancho de banda', value: '1 Gbps ilimitado' },
  ],
};

export const MOCK_SERVICE_CUSTOM_FIELDS: Readonly<Record<number, readonly { name: string; value: string }[]>> = {
  5202: [
    { name: 'Contraseña root', value: 'demo-root-no-es-real-7Q' },
    { name: 'Uso previsto', value: 'Tienda online y API de pedidos' },
  ],
  5205: [
    { name: 'IP de la licencia', value: '192.0.2.50' },
    { name: 'Clave de licencia', value: 'PLSK.DEMO-NO-REAL-0000' },
  ],
};
