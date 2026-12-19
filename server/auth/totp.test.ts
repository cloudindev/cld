import { describe, expect, it, vi } from 'vitest';

// Un código TOTP correcto vale UNA sola vez (revisión de seguridad 2026-12-19). Límites en memoria: sin
// DATABASE_URL antes de cargar los módulos.
vi.hoisted(() => {
  delete process.env.DATABASE_URL;
  delete process.env.RATE_LIMITS_RELAXED;
  process.env.AUTH_SECRET = 'prueba-'.repeat(8);
});

import { encryptSecret } from '../crypto';
import { resetEnvCache } from '../env';
import { verifySecondFactor } from './totp';
import { currentTotpCode } from './totp-core';

describe('segundo factor', () => {
  it('el mismo código no sirve dos veces; el de otra cuenta, sí', async () => {
    resetEnvCache();
    const secret = 'JBSWY3DPEHPK3PXP';
    const sealed = encryptSecret(secret, process.env.AUTH_SECRET!);
    const code = currentTotpCode(secret);
    expect(await verifySecondFactor({ id: 'cuenta-a', totpSecretEnc: sealed }, code)).toBe(true);
    expect(await verifySecondFactor({ id: 'cuenta-a', totpSecretEnc: sealed }, code)).toBe(false);
    expect(await verifySecondFactor({ id: 'cuenta-a', totpSecretEnc: sealed }, ` ${code.slice(0, 3)} ${code.slice(3)} `)).toBe(false);
    expect(await verifySecondFactor({ id: 'cuenta-b', totpSecretEnc: sealed }, code)).toBe(true);
  });

  it('sin 2FA o con un código mal formado: no', async () => {
    expect(await verifySecondFactor({ id: 'cuenta-c', totpSecretEnc: null }, '123456')).toBe(false);
  });
});
