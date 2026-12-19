import { describe, expect, it } from 'vitest';
import { cleanDomainInput, parseDomain, parseLabel, searchCandidates } from './domain';

describe('dominios de la compra', () => {
  it('normaliza lo que se escribe', () => {
    expect(cleanDomainInput('  HTTPS://www.Mi-Empresa.ES/contacto?x=1 ')).toBe('mi-empresa.es');
    expect(cleanDomainInput('mi-empresa.es.')).toBe('mi-empresa.es');
    expect(parseDomain('Mi-Empresa.com.es')).toEqual({ domain: 'mi-empresa.com.es', sld: 'mi-empresa', tld: '.com.es' });
  });

  it('IDN a punycode', () => {
    expect(parseDomain('panadería.es')?.domain).toBe('xn--panadera-i2a.es');
    expect(parseLabel('españa')).toBe('xn--espaa-rta');
  });

  it('rechaza nombres no válidos', () => {
    for (const bad of ['', 'sin-extension', '-guion.es', 'guion-.es', 'dos..puntos.es', 'a b.es', 'x.1', 'ab--cd.es', `${'a'.repeat(64)}.es`, 'a.b.c.d.e.es', 'evil.es<script>']) {
      expect(parseDomain(bad), bad).toBeNull();
    }
    expect(parseLabel('mi empresa')).toBeNull();
    expect(parseLabel('mi-empresa.es')).toBeNull();
  });

  it('sugerencias solo en extensiones que se venden', () => {
    const r = searchCandidates('mi-empresa.xyz', ['.es', '.com'], ['.es', '.com', '.net']);
    expect(r.primary).toBeNull();
    expect(r.candidates.map(c => c.domain)).toEqual(['mi-empresa.es', 'mi-empresa.com']);
    const r2 = searchCandidates('mi-empresa.com', ['.es', '.com', '.net'], ['.es', '.com', '.net']);
    expect(r2.primary?.domain).toBe('mi-empresa.com');
    expect(r2.candidates[0]!.domain).toBe('mi-empresa.com');
    expect(r2.candidates).toHaveLength(3);
    expect(searchCandidates('!!!', ['.es'], ['.es']).candidates).toEqual([]);
  });
});
