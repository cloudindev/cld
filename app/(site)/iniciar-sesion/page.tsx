// /iniciar-sesion/ · acceso al área de cliente (añadida; no existe en el original). Desde el 2026-12-19
// es real: valida con WHMCS y abre el panel /panel/ (NOTAS.md, puntos 32 y 44). Sigue siendo estática.
import type { Metadata } from 'next';
import { login as c } from '@/content/global';
import { LoginForm } from '@/components/login/LoginForm';
import { AuthFrame } from '@/components/login/AuthFrame';

export const metadata: Metadata = {
  title: { absolute: 'Iniciar sesión | Cloudin' },
  description: c.text,
  robots: { index: false, follow: true },
  alternates: { canonical: '/iniciar-sesion/' },
};

export default function LoginPage() {
  return (
    <AuthFrame
      title={c.title}
      text={c.text}
      asideText={c.text}
      foot={<>{c.noAccount} <a href={c.register.href}>{c.register.label}</a><br />{c.help.text} <a href={c.help.href}>{c.help.label}</a></>}
    >
      <LoginForm />
    </AuthFrame>
  );
}
