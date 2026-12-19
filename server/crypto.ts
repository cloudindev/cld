import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';

/**
 * Primitivas de tokens, hashes y firmas (copiadas de OLA src/lib/crypto.ts y ampliadas con cifrado).
 *  - Un token es aleatorio, nunca derivado de datos del usuario.
 *  - Solo se guarda su sha256.
 *  - Las comparaciones son de tiempo constante.
 */

export function randomToken(bytes = 32): string {
  return randomBytes(bytes).toString('base64url');
}

export function sha256(value: string): string {
  return createHash('sha256').update(value, 'utf8').digest('hex');
}

export function safeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  return timingSafeEqual(Buffer.from(a, 'utf8'), Buffer.from(b, 'utf8'));
}

/** Secreto base32 (RFC 4648, sin relleno) para TOTP. */
export function randomBase32(bytes = 20): string {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  const source = randomBytes(bytes);
  let bits = 0;
  let acc = 0;
  let out = '';
  for (const byte of source) {
    acc = (acc << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      out += alphabet[(acc >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) out += alphabet[(acc << (5 - bits)) & 31];
  return out;
}

export function signValue(value: string, secret: string): string {
  return createHmac('sha256', secret).update(value, 'utf8').digest('base64url');
}

export function signCookieValue(value: string, secret: string): string {
  return `${value}.${signValue(value, secret)}`;
}

export function readSignedCookieValue(raw: string, secret: string): string | null {
  const sep = raw.lastIndexOf('.');
  if (sep <= 0) return null;
  const value = raw.slice(0, sep);
  const signature = raw.slice(sep + 1);
  const expected = signValue(value, secret);
  return safeEqual(signature, expected) ? value : null;
}

function keyFrom(secret: string, purpose: string): Buffer {
  return createHash('sha256').update(`${purpose}:${secret}`, 'utf8').digest();
}

/** AES-256-GCM. Formato `v1.iv.tag.datos` (base64url). La clave se deriva de AUTH_SECRET y el propósito. */
export function encryptSecret(plain: string, secret: string, purpose = 'totp'): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', keyFrom(secret, purpose), iv);
  const data = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
  return ['v1', iv.toString('base64url'), cipher.getAuthTag().toString('base64url'), data.toString('base64url')].join('.');
}

export function decryptSecret(sealed: string, secret: string, purpose = 'totp'): string | null {
  const [version, iv, tag, data] = sealed.split('.');
  if (version !== 'v1' || !iv || !tag || !data) return null;
  try {
    const decipher = createDecipheriv('aes-256-gcm', keyFrom(secret, purpose), Buffer.from(iv, 'base64url'));
    decipher.setAuthTag(Buffer.from(tag, 'base64url'));
    return Buffer.concat([decipher.update(Buffer.from(data, 'base64url')), decipher.final()]).toString('utf8');
  } catch {
    return null;
  }
}
