import { describe, expect, it } from 'vitest';
import { describeAgent, maskIp } from './agent';
import { isValidIban, maskIban, normalizeIban } from './iban';

describe('sesiones: navegador e IP', () => {
  it('describe el navegador sin huella', () => {
    expect(describeAgent('Mozilla/5.0 (Macintosh; Intel Mac OS X 14_1) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.1 Safari/605.1.15')).toBe('Safari · macOS');
    expect(describeAgent('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36 Edg/131.0')).toBe('Edge · Windows');
    expect(describeAgent('Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 Chrome/131.0 Mobile Safari/537.36')).toBe('Chrome · Android');
    expect(describeAgent(null)).toBe('Dispositivo desconocido');
  });
  it('recorta la IP', () => {
    expect(maskIp('83.45.12.200')).toBe('83.45.12.x');
    expect(maskIp('2a01:4f8:c0c:1234::1')).toBe('2a01:4f8:c0c:…');
    expect(maskIp(null)).toBe('IP desconocida');
  });
});

describe('IBAN', () => {
  it('acepta IBAN válidos (con espacios) y rechaza el dígito de control mal', () => {
    expect(isValidIban('ES91 2100 0418 4502 0005 1332')).toBe(true);
    expect(isValidIban('DE89370400440532013000')).toBe(true);
    expect(isValidIban('ES92 2100 0418 4502 0005 1332')).toBe(false);
    expect(isValidIban('ES91 2100 0418 4502 0005 133')).toBe(false);
    expect(isValidIban('XX91 2100 0418 4502 0005 1332')).toBe(false);
    expect(isValidIban('4242 4242 4242 4242')).toBe(false);
  });
  it('enmascara', () => {
    expect(normalizeIban('es91 2100-0418')).toBe('ES9121000418');
    expect(maskIban('ES91 2100 0418 4502 0005 1332')).toBe('ES91 •••• 1332');
  });
});
