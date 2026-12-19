'use server';
import { redirect } from 'next/navigation';
import { z } from 'zod';
import { reauthenticate } from '@/server/auth/reauth';
import { safeNext } from '@/server/auth/session';
import { panelContext } from '@/server/panel/context';
import { RateLimitedError } from '@/server/security/rate-limit';

const schema = z.object({ password: z.string().max(200).optional(), code: z.string().max(20).optional(), next: z.string().max(300).optional() });

export interface ReauthState { error?: string }

export async function reauthAction(_prev: ReauthState, form: FormData): Promise<ReauthState> {
  const ctx = await panelContext();
  // Sesión caducada: al acceso (antes lanzaba y el cliente veía la página de error).
  if (!ctx) redirect('/iniciar-sesion/?next=%2Fpanel%2F');
  const parsed = schema.safeParse({ password: form.get('password') ?? undefined, code: form.get('code') ?? undefined, next: form.get('next') ?? undefined });
  if (!parsed.success) return { error: 'Revisa los datos.' };
  try {
    const ok = await reauthenticate(ctx, { password: parsed.data.password || undefined, code: parsed.data.code || undefined });
    if (!ok) return { error: 'La contraseña o el código no son correctos.' };
  } catch (error) {
    if (error instanceof RateLimitedError) return { error: error.customerMessage };
    return { error: 'No hemos podido comprobarlo ahora mismo. Inténtalo de nuevo en unos minutos.' };
  }
  redirect(safeNext(parsed.data.next, '/panel/'));
}
