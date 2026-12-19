'use server';
import { loginFlow, recoverFlow, registerFlow, verifyTotpFlow } from '@/server/auth/flows';
import type { AuthFormState } from '@/components/login/form-state';

// Server Actions del acceso. Next comprueba que el Origin coincide con el Host (CSRF). Toda la lógica
// (zod, límites de uso, WHMCS, sesión, auditoría) está en server/auth/flows.ts.

function bool(v: FormDataEntryValue | null): boolean {
  return v === 'on' || v === 'true' || v === '1';
}
function text(v: FormDataEntryValue | null): string {
  return typeof v === 'string' ? v : '';
}

// Al acabar se devuelve el destino y el formulario navega con una carga COMPLETA (window.location): así el
// panel no hereda los scripts de la web (Google Analytics vería rutas del panel con datos del cliente).
async function run(result: Awaited<ReturnType<typeof loginFlow>>): Promise<AuthFormState> {
  if (result.kind === 'redirect') return { status: 'redirect', to: result.to };
  if (result.kind === 'done') return { status: 'done', message: result.message };
  return { status: 'error', message: result.message, fieldErrors: result.fieldErrors, fallbackLink: result.fallbackLink };
}

export async function loginAction(_prev: AuthFormState, form: FormData): Promise<AuthFormState> {
  return run(await loginFlow({ email: text(form.get('email')), password: text(form.get('password')), remember: bool(form.get('remember')), next: text(form.get('next')) || undefined }));
}

export async function verifyTotpAction(_prev: AuthFormState, form: FormData): Promise<AuthFormState> {
  return run(await verifyTotpFlow({ code: text(form.get('code')) }));
}

export async function registerAction(_prev: AuthFormState, form: FormData): Promise<AuthFormState> {
  const state = await run(
    await registerFlow({
      firstName: text(form.get('firstName')),
      lastName: text(form.get('lastName')),
      companyName: text(form.get('companyName')),
      taxId: text(form.get('taxId')),
      email: text(form.get('email')),
      phone: text(form.get('phone')),
      address1: text(form.get('address1')),
      city: text(form.get('city')),
      state: text(form.get('state')),
      postcode: text(form.get('postcode')),
      country: text(form.get('country')) || 'ES',
      password: text(form.get('password')),
      acceptTerms: bool(form.get('acceptTerms')),
      marketingOptIn: bool(form.get('marketingOptIn')),
      next: text(form.get('next')) || undefined,
    }),
  );
  // Se devuelven los valores (sin la contraseña) para no vaciar el formulario si hay errores.
  const values: Record<string, string> = {};
  for (const k of ['firstName', 'lastName', 'companyName', 'taxId', 'email', 'phone', 'address1', 'city', 'state', 'postcode', 'country']) values[k] = text(form.get(k));
  return { ...state, values };
}

export async function recoverAction(_prev: AuthFormState, form: FormData): Promise<AuthFormState> {
  return run(await recoverFlow({ email: text(form.get('email')) }));
}
