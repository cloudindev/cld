import { describe, expect, it } from 'vitest';
import { classifyProduct } from '../panel/classify';
import { formatMb, isManageable, isSensitive, isWritable, mailboxFromParam, usagePercent } from './policy';
import { addressListSchema, aliasListSchema, homePathSchema, localPartSchema, passwordFor, passwordSchema, phpSettingsSchema, protectedPathSchema, quotaSchema, subdomainLabelSchema, wpInstallSchema, wpPathSchema } from './schemas';

describe('validación de Web Cloud', () => {
  it('contraseñas', () => {
    expect(passwordSchema.safeParse('Clave-Segura-2026').success).toBe(true);
    for (const bad of ['corta1A', 'sinmayusculas1', 'SINMINUSCULAS1', 'SinNumeros!!', 'Con espacio 1A', "Comilla'1Aa", '-Empieza1Aaa', 'Acentuada1á']) {
      expect(passwordSchema.safeParse(bad).success, bad).toBe(false);
    }
    expect(passwordFor('info').safeParse('MiInfo-2026xx').success).toBe(false);
  });
  it('nombres de buzón, alias y listas', () => {
    expect(localPartSchema.parse(' Info ')).toBe('info');
    for (const bad of ['.info', 'info.', 'in..fo', 'a@b', 'ñandú', '']) expect(localPartSchema.safeParse(bad).success, bad).toBe(false);
    expect(aliasListSchema.parse('hola, ventas\nsoporte')).toEqual(['hola', 'ventas', 'soporte']);
    expect(addressListSchema.safeParse('a@b.es c@d').success).toBe(false);
    expect(quotaSchema.parse('')).toBeNull();
    expect(quotaSchema.parse('2048')).toBe(2048);
    expect(quotaSchema.safeParse('10').success).toBe(false);
  });
  it('rutas: nunca fuera del alojamiento', () => {
    expect(homePathSchema.parse('httpdocs/tienda/')).toBe('/httpdocs/tienda');
    for (const bad of ['/httpdocs/../../etc', '/./x', '/a b', '/a;rm', '/a\nb']) expect(homePathSchema.safeParse(bad).success, bad).toBe(false);
    expect(protectedPathSchema.parse('privado/informes')).toBe('/privado/informes');
    expect(protectedPathSchema.safeParse('/../x').success).toBe(false);
    expect(wpPathSchema.parse('')).toBe('/');
    expect(wpPathSchema.parse('blog')).toBe('/blog');
    expect(wpPathSchema.safeParse('a/b').success).toBe(false);
  });
  it('subdominios reservados y WordPress', () => {
    expect(subdomainLabelSchema.safeParse('tienda').success).toBe(true);
    for (const bad of ['www', 'mail', '-a', 'a.b', 'a_b']) expect(subdomainLabelSchema.safeParse(bad).success, bad).toBe(false);
    const wp = { path: '', title: 'Mi web', adminUser: 'lucia', adminEmail: 'l@x.es', adminPassword: 'Clave-Segura-2026' };
    expect(wpInstallSchema.parse(wp).language).toBe('es_ES');
    expect(wpInstallSchema.safeParse({ ...wp, adminUser: 'admin' }).success).toBe(false);
    expect(wpInstallSchema.safeParse({ ...wp, adminUser: '--wp-cli' }).success).toBe(false);
    expect(wpInstallSchema.safeParse({ ...wp, title: '-instance-id' }).success).toBe(false);
  });
  it('PHP: valores de la lista y envío >= fichero', () => {
    const v = { version: '8.3', memoryLimit: '256M', maxExecutionTime: '60', uploadMaxFilesize: '64M', postMaxSize: '64M' };
    expect(phpSettingsSchema.safeParse(v).success).toBe(true);
    expect(phpSettingsSchema.safeParse({ ...v, postMaxSize: '32M' }).success).toBe(false);
    expect(phpSettingsSchema.safeParse({ ...v, memoryLimit: '99G' }).success).toBe(false);
    expect(phpSettingsSchema.safeParse({ ...v, version: '8.3; rm' }).success).toBe(false);
  });
});

describe('reglas de Web Cloud', () => {
  const hostingCls = classifyProduct({ productName: 'Hosting Premium', groupName: 'Hosting', type: 'hostingaccount', module: 'plesk' });
  const manualCls = classifyProduct({ productName: 'Hosting manual', groupName: 'Hosting', type: 'hostingaccount', module: '' });
  it('gestionable con Plesk: activo o suspendido, con servidor, dominio y usuario del sistema', () => {
    const s = { status: 'Active', serverId: 3, domain: 'a.es', username: 'usuarioa', classification: hostingCls };
    expect(isManageable(s)).toBe(true);
    expect(isManageable({ ...s, status: 'Suspended' })).toBe(true);
    expect(isManageable({ ...s, status: 'Cancelled' })).toBe(false);
    expect(isManageable({ ...s, serverId: null })).toBe(false);
    expect(isManageable({ ...s, domain: null })).toBe(false);
    expect(isManageable({ ...s, username: null })).toBe(false);
    expect(isManageable({ ...s, username: ' ' })).toBe(false);
    expect(isManageable({ ...s, classification: manualCls })).toBe(false);
    expect(isWritable({ status: 'Suspended' })).toBe(false);
    expect(isWritable({ status: 'Active' })).toBe(true);
  });
  it('acciones sensibles: las que borran datos o dan acceso completo', () => {
    for (const a of ['webcloud.buzon.borrar', 'webcloud.bd.borrar', 'webcloud.subdominio.borrar', 'webcloud.alojamiento.contrasena']) expect(isSensitive(a)).toBe(true);
    for (const a of ['webcloud.buzon.crear', 'webcloud.php.cambiar', 'webcloud.alias.borrar']) expect(isSensitive(a)).toBe(false);
  });
  it('formatos', () => {
    expect(usagePercent(50, 200)).toBe(25);
    expect(usagePercent(500, 200)).toBe(100);
    expect(usagePercent(5, null)).toBeNull();
    expect(formatMb(1840)).toBe('1,8 GB');
    expect(formatMb(96)).toBe('96 MB');
    expect(mailboxFromParam('info%40a.es')).toBe('info@a.es');
    expect(mailboxFromParam('%E0%A4%A')).toBeNull();
    expect(mailboxFromParam('../etc')).toBeNull();
  });
});
