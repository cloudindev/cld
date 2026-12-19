/** Reglas puras de la re-autenticación (probadas en auth.test.ts). */
export const REAUTH_WINDOW_MS = 10 * 60_000;

export function isRecentlyAuthenticated(ctx: { reauthAt: Date | null }, now = Date.now()): boolean {
  return !!ctx.reauthAt && now - ctx.reauthAt.getTime() <= REAUTH_WINDOW_MS;
}

export class ReauthRequiredError extends Error {
  constructor() {
    super('hace falta confirmar la identidad');
    this.name = 'ReauthRequiredError';
  }
}

export function assertRecentAuth(ctx: { reauthAt: Date | null }): void {
  if (!isRecentlyAuthenticated(ctx)) throw new ReauthRequiredError();
}
