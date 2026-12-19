import { describe, expect, it } from 'vitest';
import { formatVatNumber, isEuCountry, isValidVatShape, vatBody } from './vat';
import { createViesChecker, mockViesChecker, VIES_ENDPOINT } from './vies';

describe('NIF-IVA: forma', () => {
  it('España usa NIF/NIE/CIF reales, con o sin prefijo ES', () => {
    expect(isValidVatShape('ES', 'B00000001')).toBe(false); // dígito de control inventado
    expect(isValidVatShape('ES', '12345678Z')).toBe(true);
    expect(isValidVatShape('ES', 'ES12345678Z')).toBe(true);
    expect(isValidVatShape('ES', 'ESX1234567L')).toBe(true);
  });
  it('otros países de la UE y Grecia (EL)', () => {
    expect(isValidVatShape('FR', 'FR12345678901')).toBe(true);
    expect(isValidVatShape('DE', '123456789')).toBe(true);
    expect(isValidVatShape('DE', '12345678')).toBe(false);
    expect(isValidVatShape('GR', '123456789')).toBe(true);
    expect(formatVatNumber('GR', '123456789')).toBe('EL123456789');
    expect(vatBody('PT', 'PT 123.456.789')).toBe('123456789');
    expect(isValidVatShape('US', '123456789')).toBe(false);
  });
  it('países de la UE', () => {
    expect(isEuCountry('es')).toBe(true);
    expect(isEuCountry('GR')).toBe(true);
    expect(isEuCountry('GB')).toBe(false);
    expect(isEuCountry('AD')).toBe(false);
  });
});

describe('VIES', () => {
  const respond = (status: number, body: unknown, seen: string[] = []) =>
    (async (url: string | URL | Request) => {
      seen.push(String(url));
      return new Response(JSON.stringify(body), { status });
    }) as typeof fetch;

  it('válido: usa la API REST con país y número separados', async () => {
    const seen: string[] = [];
    const r = await createViesChecker(respond(200, { valid: true, name: 'ACME SARL', userError: 'VALID' }, seen))('FR', 'FR12345678901');
    expect(r).toMatchObject({ status: 'valid', name: 'ACME SARL', queried: 'FR12345678901' });
    expect(seen[0]).toBe(`${VIES_ENDPOINT}/FR/vat/12345678901`);
  });
  it('no existe, caído, error HTTP y red: nunca lanza', async () => {
    expect((await createViesChecker(respond(200, { valid: false, userError: 'INVALID' }))('DE', '123456789')).status).toBe('invalid');
    expect((await createViesChecker(respond(200, { valid: false, userError: 'MS_UNAVAILABLE' }))('DE', '123456789')).status).toBe('unavailable');
    expect((await createViesChecker(respond(500, {}))('DE', '123456789')).status).toBe('unavailable');
    const broken = (async () => {
      throw new TypeError('fetch failed');
    }) as typeof fetch;
    expect((await createViesChecker(broken)('DE', '123456789')).status).toBe('unavailable');
  });
  it('un número imposible no se envía', async () => {
    const seen: string[] = [];
    expect((await createViesChecker(respond(200, {}, seen))('DE', '12'))).toMatchObject({ status: 'bad_shape' });
    expect(seen).toHaveLength(0);
  });
  it('el simulado no sale a Internet', async () => {
    expect((await mockViesChecker('FR', 'FR12345678901')).status).toBe('valid');
    expect((await mockViesChecker('DE', '100000009')).status).toBe('invalid');
  });
});
