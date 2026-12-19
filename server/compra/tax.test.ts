import { describe, expect, it } from 'vitest';
import { estimateTax, looksLikeEuVat } from './tax';

describe('IVA estimado', () => {
  it('España peninsular 21 %, Canarias, Ceuta y Melilla sin IVA', () => {
    expect(estimateTax({ country: 'ES', postcode: '33001', taxId: '12345678Z' }, 10000)).toMatchObject({ rate: 21, taxCents: 2100 });
    expect(estimateTax({ country: 'ES', postcode: '07001', taxId: null }, 10000).rate).toBe(21);
    expect(estimateTax({ country: 'ES', postcode: '35001', taxId: null }, 10000)).toMatchObject({ rate: 0, taxCents: 0 });
    expect(estimateTax({ country: 'ES', postcode: '38300', taxId: null }, 10000).rate).toBe(0);
    expect(estimateTax({ country: 'ES', postcode: '51001', taxId: null }, 10000).rate).toBe(0);
    expect(estimateTax({ country: 'ES', postcode: '52001', taxId: null }, 10000).rate).toBe(0);
  });

  it('UE con NIF-IVA: inversión del sujeto pasivo; sin NIF-IVA: 21 %; fuera de la UE: 0', () => {
    expect(estimateTax({ country: 'FR', postcode: '75001', taxId: 'FR12345678901' }, 10000).rate).toBe(0);
    expect(estimateTax({ country: 'FR', postcode: '75001', taxId: 'abc' }, 10000).rate).toBe(21);
    expect(estimateTax({ country: 'US', postcode: '10001', taxId: null }, 10000).rate).toBe(0);
    expect(estimateTax({ country: 'GB', postcode: 'SW1A 1AA', taxId: 'GB123456789' }, 10000).rate).toBe(0);
  });

  it('formato de NIF-IVA', () => {
    expect(looksLikeEuVat('DE', 'DE 123 456 789')).toBe(true);
    expect(looksLikeEuVat('DE', '12345678')).toBe(false);
    expect(looksLikeEuVat('NL', 'NL123456789B01')).toBe(true);
    expect(looksLikeEuVat('GR', 'EL123456789')).toBe(true);
    expect(looksLikeEuVat('PT', 'PT-123.456.789')).toBe(true);
    expect(looksLikeEuVat('US', '123')).toBe(false);
  });
});
