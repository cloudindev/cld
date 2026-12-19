// /iniciar-sesion/verificar/ · segundo paso del acceso para cuentas con verificación en dos pasos (TOTP).
// Dinámica: necesita la cookie firmada del primer paso; sin ella vuelve a /iniciar-sesion/.
import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { readPendingMfa } from '@/server/auth/session';
import { AuthFrame } from '@/components/login/AuthFrame';
import { TotpForm } from '@/components/login/TotpForm';

export const metadata: Metadata = {
  title: { absolute: 'Verificación en dos pasos | Cloudin' },
  robots: { index: false, follow: false },
};

export default async function VerifyPage() {
  if (!(await readPendingMfa())) redirect('/iniciar-sesion/');
  return (
    <AuthFrame title="Verificación en dos pasos" text="Escribe el código de 6 cifras de tu aplicación de autenticación. Si no la tienes a mano, usa uno de tus códigos de recuperación." asideText="Tu cuenta está protegida con un segundo factor.">
      <TotpForm />
    </AuthFrame>
  );
}
