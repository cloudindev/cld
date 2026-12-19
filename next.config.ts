import type { NextConfig } from 'next';

// Desde el 2026-12-19 la web corre con servidor (Vercel) para alojar el panel de cliente (/panel/), el acceso
// (/iniciar-sesion/, /registro/, /recuperar/) y la compra (/comprar/). Las páginas públicas siguen siendo
// estáticas (SSG): ninguna lee cookies ni cabeceras, así que Next las prerenderiza igual que con
// `output: 'export'`. Ver NOTAS.md, punto 43, y docs/panel/architecture.md.

const securityHeaders = [
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
];

// El panel, la compra y la API no se pueden incrustar en otra web (clickjacking), no se indexan y no se cachean.
const privateHeaders = [
  { key: 'X-Frame-Options', value: 'DENY' },
  { key: 'Content-Security-Policy', value: "frame-ancestors 'none'" },
  { key: 'X-Robots-Tag', value: 'noindex, nofollow' },
  { key: 'Cache-Control', value: 'private, no-store' },
];

const frameHeaders = [
  { key: 'X-Frame-Options', value: 'DENY' },
  { key: 'Content-Security-Policy', value: "frame-ancestors 'none'" },
];

const nextConfig: NextConfig = {
  trailingSlash: true,
  images: { unoptimized: true },
  reactStrictMode: true,
  poweredByHeader: false,
  // Antes eran páginas con meta refresh (con `output: 'export'` no había redirecciones de servidor).
  // Ahora son 301 reales, como en el original (WordPress).
  async redirects() {
    return [
      { source: '/blog/author/admin_cdin/', destination: '/', statusCode: 301 },
      { source: '/blog/author/breno/', destination: '/', statusCode: 301 },
      { source: '/panel/bare-metal/', destination: '/panel/bare-metal/vps/', permanent: false },
      { source: '/panel/web-cloud/', destination: '/panel/web-cloud/alojamientos/', permanent: false },
    ];
  },
  async headers() {
    return [
      { source: '/:path*', headers: securityHeaders },
      { source: '/panel/:path*', headers: privateHeaders },
      { source: '/comprar/:path*', headers: privateHeaders },
      { source: '/api/:path*', headers: privateHeaders },
      { source: '/iniciar-sesion/verificar/', headers: privateHeaders },
      // Acceso, alta y recuperación: tampoco se pueden incrustar en otra web (clickjacking del formulario).
      // Siguen siendo páginas normales (sin no-store ni noindex). Revisión de seguridad 2026-12-19.
      { source: '/iniciar-sesion/:path*', headers: frameHeaders },
      { source: '/registro/:path*', headers: frameHeaders },
      { source: '/recuperar/:path*', headers: frameHeaders },
    ];
  },
};

export default nextConfig;
