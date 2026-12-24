// Fuentes autoalojadas: los mismos ficheros woff2 que sirve el original (subconjunto latin),
// cargados con next/font/local. Las variables CSS se consumen en styles/tokens.css.
// Solo dos familias en toda la web: Oswald (titulares en mayúsculas) y Poppins (todo lo demás). Chivo, Montserrat
// y Space Grotesk se quitaron el 2026-12-24 para unificar la tipografía (NOTAS.md, punto 62).
import localFont from 'next/font/local';

export const poppins = localFont({
  variable: '--ff-poppins',
  display: 'swap',
  adjustFontFallback: false,
  fallback: ['sans-serif'],
  src: [
    { path: '../public/wp-content/uploads/elementor/google-fonts/fonts/poppins-pxibyp8kv8jhgfvrldz8z1xlfq.woff2', weight: '300', style: 'normal' },
    { path: '../public/wp-content/uploads/elementor/google-fonts/fonts/poppins-pxieyp8kv8jhgfvrjjfecg.woff2', weight: '400', style: 'normal' },
    { path: '../public/wp-content/uploads/elementor/google-fonts/fonts/poppins-pxigyp8kv8jhgfvrjjluchta.woff2', weight: '400', style: 'italic' },
    { path: '../public/wp-content/uploads/elementor/google-fonts/fonts/poppins-pxibyp8kv8jhgfvrlgt9z1xlfq.woff2', weight: '500', style: 'normal' },
    { path: '../public/wp-content/uploads/elementor/google-fonts/fonts/poppins-pxidyp8kv8jhgfvrjjlmg1hvf9eo.woff2', weight: '500', style: 'italic' },
    { path: '../public/wp-content/uploads/elementor/google-fonts/fonts/poppins-pxibyp8kv8jhgfvrlej6z1xlfq.woff2', weight: '600', style: 'normal' },
    { path: '../public/wp-content/uploads/elementor/google-fonts/fonts/poppins-pxibyp8kv8jhgfvrlcz7z1xlfq.woff2', weight: '700', style: 'normal' },
    { path: '../public/wp-content/uploads/elementor/google-fonts/fonts/poppins-pxibyp8kv8jhgfvrldd4z1xlfq.woff2', weight: '800', style: 'normal' },
  ],
});

export const oswald = localFont({
  variable: '--ff-oswald',
  display: 'swap',
  adjustFontFallback: false,
  fallback: ['sans-serif'],
  src: [{ path: '../public/wp-content/uploads/elementor/google-fonts/fonts/oswald-tk3iwkuhhaijg752gt8g.woff2', weight: '200 700', style: 'normal' }],
});

// Fuente de iconos del tema (flechas y chevrons), mismo fichero que el original.
export const lqdIcons = localFont({
  variable: '--ff-lqd-icons',
  display: 'block',
  adjustFontFallback: false,
  src: [{ path: '../public/wp-content/themes/hub/assets/vendors/liquid-icon/lqd-essentials/fonts/lqd-essentials.woff2', weight: '400', style: 'normal' }],
});

export const fontVariables = [poppins, oswald, lqdIcons].map(f => f.variable).join(' ');
