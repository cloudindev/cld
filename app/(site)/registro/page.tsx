// /registro/ · crear una cuenta de cliente (alta en WHMCS con AddClient, detrás de WHMCS_WRITE_ENABLED).
// Estática: el formulario envía a una Server Action. NOTAS.md, punto 44.
import type { Metadata } from 'next';
import { AuthFrame } from '@/components/login/AuthFrame';
import { RegisterForm } from '@/components/login/RegisterForm';

export const metadata: Metadata = {
  title: { absolute: 'Crear una cuenta | Cloudin' },
  description: 'Crea tu cuenta de cliente de Cloudin para contratar hosting, servidores y dominios.',
  robots: { index: false, follow: true },
  alternates: { canonical: '/registro/' },
};

export default function RegisterPage() {
  return (
    <AuthFrame
      title="Crea tu cuenta"
      text="Con tu cuenta contratas y gestionas tus servicios, ves tus facturas y abres tickets. Usamos estos datos para tus facturas."
      asideText="Hosting, servidores y dominios desde un solo panel."
      foot={<>¿Ya eres cliente? <a href="/iniciar-sesion/">Inicia sesión</a></>}
    >
      <RegisterForm />
    </AuthFrame>
  );
}
