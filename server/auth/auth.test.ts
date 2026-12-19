import { describe, expect, it } from 'vitest';
import { decryptSecret, encryptSecret, readSignedCookieValue, sha256, signCookieValue } from '../crypto';
import { safeNext } from './next';
import { isRecentlyAuthenticated, REAUTH_WINDOW_MS } from './reauth-core';
import { registerSchema } from './schemas';
import { currentTotpCode, verifyTotpCode } from './totp-core';

const SECRET = 'x'.repeat(40);

describe('safeNext (sin redirecciones abiertas)', () => {
  it.each([
    ['/panel/facturas/', '/panel/facturas/'],
    ['/comprar/revision/', '/comprar/revision/'],
    ['/panel', '/panel'],
    ['https://malo.example/panel/', '/panel/'],
    ['//malo.example/', '/panel/'],
    ['/panel//malo.example', '/panel/'],
    ['/\\malo.example', '/panel/'],
    ['/blog/', '/panel/'],
    [undefined, '/panel/'],
  ])('%s → %s', (input, expected) => expect(safeNext(input)).toBe(expected));
});

describe('cookies firmadas y secretos cifrados', () => {
  it('firma y detecta manipulaciones', () => {
    const signed = signCookieValue('cuenta|1|/panel/', SECRET);
    expect(readSignedCookieValue(signed, SECRET)).toBe('cuenta|1|/panel/');
    expect(readSignedCookieValue(signed.replace('cuenta', 'otra'), SECRET)).toBeNull();
    expect(readSignedCookieValue(signed, 'y'.repeat(40))).toBeNull();
  });
  it('cifra el secreto TOTP (AES-GCM) y no lo descifra con otra clave', () => {
    const sealed = encryptSecret('JBSWY3DPEHPK3PXP', SECRET);
    expect(sealed).not.toContain('JBSWY3DPEHPK3PXP');
    expect(decryptSecret(sealed, SECRET)).toBe('JBSWY3DPEHPK3PXP');
    expect(decryptSecret(sealed, 'z'.repeat(40))).toBeNull();
    expect(decryptSecret('basura', SECRET)).toBeNull();
  });
  it('sha256 estable', () => {
    expect(sha256('a')).toHaveLength(64);
  });
});

describe('TOTP', () => {
  it('acepta el código actual y rechaza basura', () => {
    const secret = 'JBSWY3DPEHPK3PXP';
    expect(verifyTotpCode(secret, currentTotpCode(secret))).toBe(true);
    expect(verifyTotpCode(secret, '12345')).toBe(false);
    expect(verifyTotpCode(secret, 'abcdef')).toBe(false);
  });
});

describe('re-autenticación', () => {
  it('vale durante la ventana', () => {
    const now = Date.now();
    expect(isRecentlyAuthenticated({ reauthAt: new Date(now - 60_000) }, now)).toBe(true);
    expect(isRecentlyAuthenticated({ reauthAt: new Date(now - REAUTH_WINDOW_MS - 1) }, now)).toBe(false);
    expect(isRecentlyAuthenticated({ reauthAt: null }, now)).toBe(false);
  });
});

describe('alta: validación', () => {
  const base = {
    firstName: 'Ana', lastName: 'Prueba', companyName: '', taxId: '12345678Z', email: 'ana@cloudin.test', phone: '600000000',
    address1: 'Calle Falsa 1', city: 'Oviedo', state: 'Asturias', postcode: '33001', country: 'ES', password: 'unaClave2026', acceptTerms: true, marketingOptIn: false,
  };
  it('acepta un alta correcta', () => expect(registerSchema.safeParse(base).success).toBe(true));
  it('rechaza NIF, CP, teléfono y contraseña malos, y sin aceptar condiciones', () => {
    const a = registerSchema.safeParse({ ...base, password: 'corta', acceptTerms: false });
    expect(a.success ? [] : a.error.issues.map(i => i.path[0])).toEqual(expect.arrayContaining(['password', 'acceptTerms']));
    // Las comprobaciones cruzadas (NIF, CP, teléfono) corren cuando el resto es válido.
    const b = registerSchema.safeParse({ ...base, taxId: '12345678A', postcode: '99999', phone: '12' });
    expect(b.success ? [] : b.error.issues.map(i => i.path[0])).toEqual(expect.arrayContaining(['taxId', 'postcode', 'phone']));
  });
});
