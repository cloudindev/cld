import { authenticator } from 'otplib';

/** Un paso de tolerancia a cada lado, para relojes desajustados. */
authenticator.options = { window: 1 };

/** Comprueba un código de 6 cifras. Nunca lanza con entradas mal formadas. */
export function verifyTotpCode(secret: string, code: string): boolean {
  const token = code.replace(/\s/g, '');
  if (!/^[0-9]{6}$/.test(token)) return false;
  try {
    return authenticator.check(token, secret);
  } catch {
    return false;
  }
}

export function currentTotpCode(secret: string): string {
  return authenticator.generate(secret);
}
