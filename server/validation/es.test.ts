import { describe, expect, it } from 'vitest';
import { isValidCif, isValidNie, isValidNif, isValidSpanishPostcode, isValidSpanishTaxId, toWhmcsPhone } from './es';

describe('documentos españoles', () => {
  it('NIF', () => {
    expect(isValidNif('12345678Z')).toBe(true);
    expect(isValidNif('12345678A')).toBe(false);
    expect(isValidNif('00000002T')).toBe(false);
    expect(isValidNif('00000002w')).toBe(true);
  });
  it('NIE', () => {
    expect(isValidNie('X1234567L')).toBe(true);
    expect(isValidNie('Y1234567X')).toBe(true);
    expect(isValidNie('X1234567A')).toBe(false);
  });
  it('CIF', () => {
    expect(isValidCif('B12345674')).toBe(true);
    expect(isValidCif('B12345675')).toBe(false);
    expect(isValidCif('Q2826000H')).toBe(true);
  });
  it('cualquiera', () => {
    expect(isValidSpanishTaxId('b-12345674')).toBe(true);
    expect(isValidSpanishTaxId('hola')).toBe(false);
  });
  it('código postal', () => {
    expect(isValidSpanishPostcode('33001')).toBe(true);
    expect(isValidSpanishPostcode('53001')).toBe(false);
    expect(isValidSpanishPostcode('3300')).toBe(false);
  });
  it('teléfono al formato de WHMCS', () => {
    expect(toWhmcsPhone('600 000 001')).toBe('+34.600000001');
    expect(toWhmcsPhone('+34 600000001')).toBe('+34.600000001');
    expect(toWhmcsPhone('0034600000001')).toBe('+34.600000001');
    expect(toWhmcsPhone('123')).toBeNull();
  });
});
