// Textos y enlaces literales del header y footer del original (comunes a las 90 URLs).
// Los enlaces internos del original son absolutos (https://cloudin.pro/...) y aquí son relativos
// para que la réplica funcione en cualquier dominio; los externos se mantienen idénticos.

export const logo = { src: '/wp-content/uploads/2021/06/cloudin.png', alt: 'Cloudin', width: 120, height: 26 };

export type NavItem = { label: string; href: string; badge?: string; submenu?: 'hosting' };

// Menú principal (cambiado a petición del cliente; ver NOTAS.md, puntos 31 y 37): Hosting con desplegable,
// Páginas Web, Ciberseguridad (/seguridad/) y Correo son nuevas; Cloud, Casos de éxito y Contacto se quitaron del menú (las páginas y
// secciones siguen existiendo). Academy ya no tiene submenú: es un enlace a la derecha, junto a «Iniciar sesión».
export const mainNav: NavItem[] = [
  { label: 'Hosting', href: '/hosting/', submenu: 'hosting' },
  { label: 'Dominios', href: '/dominios/' },
  { label: 'Páginas Web', href: '/paginas-web/' },
  { label: 'Ciberseguridad', href: '/seguridad/' },
  { label: 'Correo', href: '/correo/' },
];

// Enlace a Academy, a la derecha junto a «Iniciar sesión». Academy (Centro de Ayuda) ya está dentro de la web
// (/academy/, ver NOTAS.md, punto 38); antes era un sitio aparte, cloudin.academy. Conserva la flecha del menú.
export const academyLink = { label: 'Academy', href: '/academy/' };

// Submenú Hosting: cada opción tiene su página (content/hosting.ts; ver NOTAS.md, punto 67).
export const hostingMenu = {
  mainTitle: 'Hosting',
  main: [
    { title: 'Hosting Web', href: '/hosting-web/', icon: '/wp-content/uploads/2020/10/hosting-wordpress.png' },
    { title: 'Hosting VPS', href: '/hosting-vps/', icon: '/wp-content/uploads/2020/10/alojamiento-web.png' },
    { title: 'Hosting GPU', href: '/hosting-gpu/', icon: '/icons/hosting-gpu.png' }, // icono «Hosting web» de Academy sin la nube (ver NOTAS.md, punto 31)
  ],
  specializedTitle: 'Casos de uso',
  specialized: [
    { title: 'Hosting node.js for apps', text: 'Despliega y escala tus aplicaciones Node.js.', href: '/hosting-nodejs/' },
    { title: 'Hosting Wordpress', text: 'Optimizado para que tu WordPress vuele.', href: '/hosting-wordpress/' },
    { title: 'Hosting Woocommerce', text: 'Tu tienda online rápida y segura.', href: '/hosting-woocommerce/' },
  ],
} as const;

// Botón de la barra principal (en el original «Únete» → /unete/; cambiado a petición del cliente).
export const uneteButton = { label: 'Iniciar sesión', href: '/iniciar-sesion/' };

export const footer = {
  logo: { src: '/wp-content/uploads/2024/04/cloudin.svg', alt: 'cloudin', width: 120, height: 29 },
  region: {
    label: 'Cambiar región',
    // En el original los tres llevan href="#"; Francia e Italia con un target malformado (ver NOTAS.md).
    items: [
      { label: 'Portugal (soon)', flag: '/wp-content/uploads/2024/05/portugal.png', target: '_self' },
      { label: 'Francia', flag: '/wp-content/uploads/2024/05/francia.png', target: '_blank"', rel: 'nofollow' },
      { label: 'Italia', flag: '/wp-content/uploads/2024/05/italia.png', target: '_blank"', rel: 'nofollow' },
    ],
  },
  topMenu: [
    { label: 'Soporte', href: '/panel/soporte/nuevo/', external: false, rel: undefined },
    { label: 'Contacto', href: '/contacto', external: false, rel: undefined },
    { label: 'Academy', href: '/academy/', external: false, rel: undefined },
    // va al mismo sitio que «Iniciar sesión» de la cabecera (antes, al login de WHMCS)
    { label: '|\u00a0\u00a0\u00a0\u00a0\u00a0Área de cliente', href: uneteButton.href, external: false, rel: undefined },
  ],
  vat: 'Los precios no incluyen IVA',
  helpEyebrow: '¿Te ayudamos?',
  phone: { label: '+34 900 433 400', href: 'tel:+34900433400' },
  copyright: '© Cloudin | Todos los derechos Reservados',
  operatedBy: 'This website is operated by Cloudin Hosting SL (VAT B56282924). “Cloudin” is a Registered Trademark of Cloudin Hosting SL.',
  legal: [
    { label: 'Aviso legal', href: '/aviso-legal/' },
    { label: 'Privacidad', href: '/privacidad/' },
    { label: 'Cookies', href: '/cookies/', tooltip: true },
    { label: 'Accesibilidad', href: '/accesibilidad/' },
    { label: 'Política de abuso', href: '/politica-abuso/' },
    { label: 'Política de seguridad', href: '/politica-seguridad/' },
  ],
  cookiesTooltip: { title: '¿Busca una exención de responsabilidad sobre cookies?', text: 'No utilizamos cookies, así que relájate y navega .' },
  social: [
    { label: 'Instagram', href: 'https://www.instagram.com/cloudin.pro/', icon: 'instagram' },
    { label: 'Linkedin', href: 'https://www.linkedin.com/company/cloudinhosting', icon: 'linkedin' },
  ],
  purpose: 'Nuestro propósito es ayudar a las personas y organizaciones a soñar en grande y avanzar más rápido brindando tecnología en un entorno seguro y confiable para almacenar y procesar datos digitales.',
  columns: [
    {
      title: 'Cloud Computing',
      links: [
        { label: '¿Qué es la nube?', href: '/blog/que-es-la-nube/' },
        { label: 'IaaS (Infrastucture as a Service)', href: '/blog/que-es-el-iaas-infrastructure-as-a-service/' },
      ],
    },
    {
      title: 'Hosting web',
      links: [
        { label: 'Hosting web', href: '/hosting/' },
        { label: 'Dominios', href: '/dominios/' },
        { label: 'Diseño páginas web', href: '/diseno-paginas-web-asturias/' },
        { label: 'Posicionamiento SEO', href: '/posicionamiento-seo-asturias/' },
        { label: 'Alojamiento web en Asturias', href: '/alojamiento-web-asturias/' },
      ],
    },
    {
      title: 'Conócenos',
      links: [
        { label: 'Data Center España', href: '/data-center-espana/' },
        { label: 'Únete', href: '/unete/' },
        { label: 'Blog', href: '/blog/' },
      ],
    },
  ],
};

/* ---------- Pantalla «Iniciar sesión» (añadida; no existe en el original). Desde el 2026-12-19 es real: ver NOTAS.md, punto 44 ---------- */
export const login = {
  title: 'Accede a tu área de cliente',
  text: 'Gestiona tus dominios, hosting, servidores y facturas desde un solo lugar.',
  email: 'Correo electrónico',
  emailPlaceholder: 'tu@empresa.com',
  password: 'Contraseña',
  show: 'Mostrar', hide: 'Ocultar',
  remember: 'Recordarme',
  forgot: { label: '¿Has olvidado tu contraseña?', href: '/recuperar/' },
  submit: 'Iniciar sesión',
  sending: 'Comprobando…',
  noAccount: '¿Aún no eres cliente?',
  register: { label: 'Crea tu cuenta', href: '/registro/' },
  panel: { label: 'Entrar desde el panel de clientes', href: 'https://panel.cloudin.pro/index.php?rp=/login' },
  help: { text: '¿Necesitas ayuda?', label: 'Abre un ticket de soporte', href: '/panel/soporte/nuevo/' },
  loggedIn: 'Ya has iniciado sesión.',
  goPanel: 'Ir a mi panel',
};
