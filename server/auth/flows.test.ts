import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';

// Acceso (revisión de seguridad 2026-12-19) con el WHMCS SIMULADO. Se sustituyen la base de datos (cuentas
// y sesiones), la auditoría, los límites y la IP. Lo importante:
//  - solo el TITULAR de la cuenta de WHMCS entra (un usuario invitado no hereda la cuenta del titular);
//  - con el 2FA de WHMCS activo no se entra solo con la contraseña;
//  - los mensajes no dicen si un correo existe.

const state = vi.hoisted(() => ({ totp: null as string | null, sessions: 0, linked: [] as { whmcsClientId: number; whmcsUserId: number | null }[] }));
const audits = vi.hoisted(() => [] as { action: string; result: string; detail?: string }[]);

vi.mock('./accounts', async importOriginal => ({
  ...(await importOriginal<typeof import('./accounts')>()),
  linkAccount: vi.fn(async (input: { whmcsClientId: number; whmcsUserId: number | null; email: string }) => {
    state.linked.push({ whmcsClientId: input.whmcsClientId, whmcsUserId: input.whmcsUserId });
    return { id: 'acc-1', source: 'mock', whmcsClientId: input.whmcsClientId, whmcsUserId: input.whmcsUserId, email: input.email, displayName: null, totpSecretEnc: state.totp, disabledAt: null };
  }),
  findAccountById: vi.fn(async () => null),
}));
vi.mock('./session', () => ({
  createSession: vi.fn(async () => {
    state.sessions += 1;
    return { sessionId: 'ses-1' };
  }),
  setPendingMfa: vi.fn(async () => undefined),
  readPendingMfa: vi.fn(async () => null),
  safeNext: (n: string | undefined) => n ?? '/panel/',
}));
vi.mock('../audit', () => ({ audit: vi.fn(async (e: { action: string; result: string; detail?: string }) => void audits.push(e)) }));
vi.mock('../security/limits', () => ({ enforceRateLimit: vi.fn(async () => undefined), clearRateLimit: vi.fn(async () => undefined) }));
vi.mock('../security/request', () => ({ requestMeta: vi.fn(async () => ({ ip: '198.51.100.7', userAgent: 'vitest' })) }));

import { resetEnvCache } from '../env';
import { billing, resetProviders } from '../providers';
import { enforceRateLimit } from '../security/limits';
import { identityChanged } from './accounts';
import { loginFlow, recoverFlow } from './flows';

const LOGIN = { email: 'demo@cloudin.test', password: 'Cloudin-Demo-2026', remember: false };
const saved = { ...process.env };

beforeEach(() => {
  process.env.USE_MOCK_PROVIDERS = 'true';
  delete process.env.MOCK_WRITES_DISABLED;
  delete process.env.DATABASE_URL;
  resetEnvCache();
  resetProviders();
  state.totp = null;
  state.sessions = 0;
  state.linked.length = 0;
  audits.length = 0;
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
});

afterAll(() => {
  process.env = saved;
  resetEnvCache();
  resetProviders();
  vi.restoreAllMocks();
});

describe('login', () => {
  it('el titular entra y se enlaza a SU cliente', async () => {
    vi.spyOn(billing(), 'validateLogin').mockResolvedValue({ userId: 7001, twoFactorEnabled: false });
    vi.spyOn(billing(), 'clientsForUser').mockResolvedValue([{ clientId: 9002, isOwner: false }, { clientId: 9001, isOwner: true }]);
    expect(await loginFlow(LOGIN)).toEqual({ kind: 'redirect', to: '/panel/' });
    expect(state.linked).toEqual([{ whmcsClientId: 9001, whmcsUserId: 7001 }]);
    expect(state.sessions).toBe(1);
  });

  it('un usuario solo invitado (no titular) no entra ni se queda con la cuenta del titular', async () => {
    vi.spyOn(billing(), 'validateLogin').mockResolvedValue({ userId: 7055, twoFactorEnabled: false });
    vi.spyOn(billing(), 'clientsForUser').mockResolvedValue([{ clientId: 9001, isOwner: false }]);
    const r = await loginFlow(LOGIN);
    expect(r).toMatchObject({ kind: 'error', fallbackLink: { href: expect.stringContaining('panel.cloudin.pro') } });
    expect(state.linked).toHaveLength(0);
    expect(state.sessions).toBe(0);
    expect(audits).toContainEqual(expect.objectContaining({ action: 'auth.login', result: 'failure', detail: 'usuario invitado, no titular' }));
  });

  it('2FA activo en WHMCS y sin 2FA en el panel: no basta la contraseña', async () => {
    vi.spyOn(billing(), 'validateLogin').mockResolvedValue({ userId: 7001, twoFactorEnabled: true });
    const r = await loginFlow(LOGIN);
    expect(r).toMatchObject({ kind: 'error', message: expect.stringContaining('verificación en dos pasos') });
    expect(state.sessions).toBe(0);
    expect(audits).toContainEqual(expect.objectContaining({ action: 'auth.login', result: 'denied' }));
  });

  it('2FA activo en WHMCS y también en el panel: pasa al código del panel', async () => {
    state.totp = 'cifrado';
    vi.spyOn(billing(), 'validateLogin').mockResolvedValue({ userId: 7001, twoFactorEnabled: true });
    expect(await loginFlow(LOGIN)).toEqual({ kind: 'redirect', to: '/iniciar-sesion/verificar/' });
    expect(state.sessions).toBe(0);
  });

  it('correo inexistente y contraseña mala dan el MISMO mensaje', async () => {
    const unknown = await loginFlow({ ...LOGIN, email: 'nadie@cloudin.test' });
    const wrong = await loginFlow({ ...LOGIN, password: 'otra-cosa-123' });
    expect(unknown).toEqual(wrong);
    expect(unknown).toEqual({ kind: 'error', message: 'El correo o la contraseña no son correctos.' });
  });

  it('cuenta los intentos por IP, por IP+correo y por correo (fuerza bruta repartida)', async () => {
    await loginFlow({ ...LOGIN, password: 'mala-123456' });
    const names = vi.mocked(enforceRateLimit).mock.calls.map(c => c[0]);
    expect(names).toEqual(expect.arrayContaining(['loginIp', 'login', 'loginAccount']));
  });

  it('recuperar: la misma respuesta exista o no el correo', async () => {
    const a = await recoverFlow({ email: 'demo@cloudin.test' });
    const b = await recoverFlow({ email: 'nadie@cloudin.test' });
    expect(a).toEqual(b);
    expect(a.kind).toBe('done');
  });
});

describe('cuenta local', () => {
  it('cambia de persona solo si los dos ids de usuario de WHMCS se conocen y difieren', () => {
    expect(identityChanged(7001, 7002)).toBe(true);
    expect(identityChanged(7001, 7001)).toBe(false);
    expect(identityChanged(null, 7001)).toBe(false);
    expect(identityChanged(7001, null)).toBe(false);
  });
});
