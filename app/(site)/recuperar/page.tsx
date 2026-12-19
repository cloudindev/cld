// /recuperar/ · recuperar la contraseña. La contraseña es la de WHMCS: se pide su email de
// restablecimiento (ResetPassword, detrás de WHMCS_WRITE_ENABLED) y el cambio se hace en la página de
// WHMCS a la que lleva ese email. NOTAS.md, punto 44.
import type { Metadata } from 'next';
import { AuthFrame } from '@/components/login/AuthFrame';
import { RecoverForm } from '@/components/login/RecoverForm';

export const metadata: Metadata = {
  title: { absolute: 'Recuperar la contraseña | Cloudin' },
  robots: { index: false, follow: true },
  alternates: { canonical: '/recuperar/' },
};

export default function RecoverPage() {
  return (
    <AuthFrame
      title="Recupera tu contraseña"
      text="Escribe el correo de tu cuenta y te enviaremos un enlace para crear una contraseña nueva."
      asideText="Vuelve a tu panel en un par de minutos."
      foot={<>¿Te has acordado? <a href="/iniciar-sesion/">Inicia sesión</a></>}
    >
      <RecoverForm />
    </AuthFrame>
  );
}
