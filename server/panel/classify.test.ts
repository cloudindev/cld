import { describe, expect, it } from 'vitest';
import { classifyProduct } from './classify';

// Productos reales del catálogo de WHMCS de Cloudin (nombre, grupo, tipo y módulo; sin datos de clientes).
const cases: [string, string, string, string | null, string, string][] = [
  ['Starter', 'Hosting Web', 'hostingaccount', 'plesk', 'web-cloud', 'hosting'],
  ['Business', 'Hosting Web', 'hostingaccount', 'plesk', 'web-cloud', 'hosting'],
  ['Cloud In1', 'Cloud Compute', 'hostingaccount', 'plesk', 'web-cloud', 'hosting'],
  ['Premium', 'Hosting Wordpress', 'hostingaccount', 'plesk', 'web-cloud', 'hosting'],
  ['Reseller', 'Reseller', 'reselleraccount', 'plesk', 'web-cloud', 'hosting'],
  ['Correo Start', 'Correo', 'hostingaccount', 'plesk', 'web-cloud', 'email'],
  ['Correo Premium', 'Correo', 'hostingaccount', 'plesk', 'web-cloud', 'email'],
  ['VPS KVM Starter Int.', 'Servidores VPS', 'server', null, 'bare-metal', 'vps'],
  ['CVPS 1', 'Servidores VPS', 'server', 'plesk', 'bare-metal', 'vps'],
  ['VPS L', 'Servidores VPS', 'server', 'plesk', 'bare-metal', 'vps'],
  ['Servidor dedicado Starter', 'Servidores Bare Metal Cloud', 'hostingaccount', null, 'bare-metal', 'dedicated'],
  ['IP adicional', 'Servidores Bare Metal Cloud', 'other', null, 'bare-metal', 'ip'],
  ['Snapshot Int.', 'Servidores Bare Metal Cloud', 'other', null, 'bare-metal', 'baremetal-addon'],
  ['Backup automatizado Int.', 'Servidores Bare Metal Cloud', 'other', null, 'bare-metal', 'baremetal-addon'],
  ['Ampliación almacenamiento disco 320GB', 'Servidores Bare Metal Cloud', 'other', null, 'bare-metal', 'baremetal-addon'],
  ['Licencia Plesk Dominios ilimitados Int.', 'Addons Bare Metal Server', 'other', null, 'bare-metal', 'licenses'],
  ['Licencia Plesk Web Admin 10 dominios', 'Addons Bare Metal Server', 'other', null, 'bare-metal', 'licenses'],
  ['Licencia anual Elementor Pro Wordpress Plugin Promo', 'Licencias plugins Wordpress', 'other', 'licensing', 'otros', 'software-license'],
  ['Wordfence Wordpress plugin protección', 'Licencias plugins Wordpress', 'other', null, 'otros', 'software-license'],
  ['Licencia Usuario Noti CRM', 'Noti', 'other', null, 'otros', 'software-license'],
  ['Securización Wordpress y actualización permanente', 'Wordpress Addons', 'other', null, 'otros', 'agency'],
  ['Plan SEO 10 palabras Basic', 'The Squads', 'other', null, 'otros', 'agency'],
  ['Gestión Campaña Meta Ads Starter', 'The Squads', 'other', null, 'otros', 'agency'],
  ['Hosting Premium', 'The Squads', 'hostingaccount', 'plesk', 'web-cloud', 'hosting'],
  ['Hosting 3GB', 'Agencia Chiwake', 'hostingaccount', null, 'web-cloud', 'hosting'],
  ['Hosting Web Kit Digital', 'General', 'hostingaccount', 'plesk', 'web-cloud', 'hosting'],
  ['Registro de dominio .es', 'Agencia Chiwake', 'other', null, 'otros', 'domain-service'],
  ['Transferencia de dominio', 'Agencia Chiwake', 'other', null, 'otros', 'domain-service'],
  ['Certificado SSL', 'Agencia Chiwake', 'other', null, 'otros', 'ssl'],
  ['Horas diseño Web', 'General', 'other', null, 'otros', 'agency'],
  ['Mantenimiento Web,\tHosting, Cuentas de correo, soporte técnico', 'Corem Hispania', 'other', null, 'otros', 'agency'],
  ['NAS Synology', 'General', 'other', null, 'otros', 'agency'],
];

describe('classifyProduct', () => {
  it.each(cases)('%s (%s) → %s', (productName, groupName, type, module, universe, section) => {
    const c = classifyProduct({ productName, groupName, type, module });
    expect(c.universe).toBe(universe);
    expect(c.section).toBe(section);
  });

  it('sabe quién gestiona cada servicio', () => {
    expect(classifyProduct({ productName: 'Starter', groupName: 'Hosting Web', type: 'hostingaccount', module: 'plesk' }).managedBy).toBe('plesk');
    expect(classifyProduct({ productName: 'VPS KVM Starter Int.', groupName: 'Servidores VPS', type: 'server', module: null }).managedBy).toBe('manual');
    expect(classifyProduct({ productName: 'Licencia anual Elementor Pro', groupName: 'Licencias plugins Wordpress', type: 'other', module: 'licensing' }).managedBy).toBe('licensing');
  });

  it('sin tipo ni módulo (solo nombre y grupo de GetClientsProducts) también clasifica', () => {
    expect(classifyProduct({ productName: 'CVPS 2', groupName: 'Servidores VPS' }).section).toBe('vps');
    expect(classifyProduct({ productName: 'Correo Premium', groupName: 'Correo' }).section).toBe('email');
    expect(classifyProduct({ productName: 'Plan RRSS Starter', groupName: 'General' }).universe).toBe('otros');
    expect(classifyProduct({ productName: 'Premium', groupName: 'Hosting Web' }).section).toBe('hosting');
    expect(classifyProduct({ productName: 'Cloud In1', groupName: 'Cloud Compute' }).section).toBe('hosting');
    expect(classifyProduct({ productName: 'Hosting Premium', groupName: 'The Squads' }).section).toBe('hosting');
    expect(classifyProduct({ productName: 'Corporate', groupName: 'Agencia X', hasServer: true }).section).toBe('hosting');
    expect(classifyProduct({ productName: 'Mantenimiento Web, Hosting y correo', groupName: 'Corem Hispania', type: 'other' }).universe).toBe('otros');
  });
});
