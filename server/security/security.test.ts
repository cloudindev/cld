import { describe, expect, it } from 'vitest';
import { redactSecrets } from '../audit/redact';
import { isSameOrigin } from './origin';
import { checkRateLimit, MemoryRateLimitStore, RATE_LIMITS, rateLimitKey } from './rate-limit';

describe('mismo origen (CSRF)', () => {
  const base = { referer: null, host: 'cloudin.pro', forwardedProto: 'https', allowedOrigins: ['https://cloudin.pro'] };
  it('acepta la propia web', () => {
    expect(isSameOrigin({ ...base, origin: 'https://cloudin.pro' })).toBe(true);
    expect(isSameOrigin({ ...base, origin: null, referer: 'https://cloudin.pro/panel/' })).toBe(true);
  });
  it('rechaza otros orígenes, origen nulo o sin cabeceras', () => {
    expect(isSameOrigin({ ...base, origin: 'https://malo.example' })).toBe(false);
    expect(isSameOrigin({ ...base, origin: 'null' })).toBe(false);
    expect(isSameOrigin({ ...base, origin: null })).toBe(false);
    expect(isSameOrigin({ ...base, origin: 'http://cloudin.pro' })).toBe(false);
  });
  it('localhost solo si se permite (desarrollo)', () => {
    expect(isSameOrigin({ ...base, host: 'x', origin: 'http://localhost:3000' })).toBe(false);
    expect(isSameOrigin({ ...base, host: 'x', origin: 'http://localhost:3000', allowLocalhost: true })).toBe(true);
  });
  it('previews de Vercel: el host de la petición', () => {
    expect(isSameOrigin({ ...base, host: 'cld-git-x.vercel.app', origin: 'https://cld-git-x.vercel.app' })).toBe(true);
  });
});

describe('límites de uso', () => {
  it('corta al pasar el límite y se reabre al acabar la ventana', async () => {
    const store = new MemoryRateLimitStore();
    const rule = RATE_LIMITS.login;
    const t0 = 1_000_000;
    for (let i = 0; i < rule.limit; i += 1) expect((await checkRateLimit(store, 'login', 'ip|a@b.test', t0)).allowed).toBe(true);
    const blocked = await checkRateLimit(store, 'login', 'ip|a@b.test', t0 + 1000);
    expect(blocked.allowed).toBe(false);
    expect(blocked.retryAfterSeconds).toBeGreaterThan(0);
    expect((await checkRateLimit(store, 'login', 'ip|otro@b.test', t0)).allowed).toBe(true);
    expect((await checkRateLimit(store, 'login', 'ip|a@b.test', t0 + rule.windowMs + 1)).allowed).toBe(true);
  });
  it('la clave no guarda el email ni la IP en claro', () => {
    const key = rateLimitKey('login', '203.0.113.9|ana@cloudin.test');
    expect(key).not.toContain('ana');
    expect(key).not.toContain('203.0.113.9');
  });
});

describe('auditoría sin secretos', () => {
  it('oculta contraseñas, EPP, tokens e IBAN a cualquier profundidad', () => {
    const r = redactSecrets({ password: 'x', ns: ['a'], contact: { authCode: 'y', iban: 'ES00', name: 'ok' }, api_key: 'k', totpSecret: 's' }) as Record<string, unknown>;
    expect(r).toEqual({ password: '[oculto]', ns: ['a'], contact: { authCode: '[oculto]', iban: '[oculto]', name: 'ok' }, api_key: '[oculto]', totpSecret: '[oculto]' });
  });
});

describe('límites relajados (solo pruebas con el simulado)', () => {
  it('el factor multiplica el límite', async () => {
    const store = new MemoryRateLimitStore();
    for (let i = 0; i < RATE_LIMITS.login.limit * 3; i += 1) expect((await checkRateLimit(store, 'login', 'k', 1, 100)).allowed).toBe(true);
  });
});
