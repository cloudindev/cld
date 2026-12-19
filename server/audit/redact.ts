/**
 * Limpia lo que se guarda en `audit_log.before/after`: fuera contraseñas, códigos EPP, tokens, secretos
 * TOTP y números de tarjeta o cuenta, a cualquier profundidad. Los textos largos se recortan.
 */
const SECRET = /(pass(word)?|secret|token|epp|auth_?code|authcode|totp|otp|cvv|card_?num|cardnumber|iban|bank_?account|api_?key|recovery)/i;

export function redactSecrets(value: unknown, depth = 0): unknown {
  if (depth > 6) return '[…]';
  if (Array.isArray(value)) return value.slice(0, 50).map(v => redactSecrets(v, depth + 1));
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) out[k] = SECRET.test(k) ? '[oculto]' : redactSecrets(v, depth + 1);
    return out;
  }
  if (typeof value === 'string' && value.length > 500) return `${value.slice(0, 500)}…`;
  return value;
}
