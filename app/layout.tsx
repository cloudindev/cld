import type { Metadata, Viewport } from 'next';
import { fontVariables } from './fonts';
import '@/styles/tokens.css';
import '@/styles/globals.css';

// Layout raíz: solo <html>, fuentes y estilos base. La web pública (cabecera, pie, Google Analytics y
// Olabrain) está en app/(site)/layout.tsx; el panel de cliente tiene el suyo en app/panel/layout.tsx.
// Así el panel no carga la cabecera de la web ni envía a Google Analytics rutas con datos del cliente.

export const metadata: Metadata = {
  metadataBase: new URL('https://cloudin.pro'),
  icons: {
    shortcut: '/wp-content/themes/hub/favicon.png',
    icon: [
      { url: '/wp-content/uploads/2024/04/favicon-1-150x150.png', sizes: '32x32' },
      { url: '/wp-content/uploads/2024/04/favicon-1.png', sizes: '192x192' },
    ],
    apple: '/wp-content/uploads/2024/04/favicon-1.png',
  },
  other: {
    'mobile-web-app-capable': 'yes',
    'apple-mobile-web-app-capable': 'yes',
    'msapplication-TileImage': 'https://cloudin.pro/wp-content/uploads/2024/04/favicon-1.png',
  },
};

export const viewport: Viewport = { width: 'device-width', initialScale: 1 };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="es" className={fontVariables}>
      <body>{children}</body>
    </html>
  );
}
