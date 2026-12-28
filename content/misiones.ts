// Home · «Más formas de crecer»: las misiones de Cloudy. Tres tarjetas; al elegir una, aparece su vídeo con
// dos planes (ver NOTAS.md, puntos 39 y 69).
// Los planes con `pid` son productos reales de WHMCS: su precio mensual se lee de WHMCS (components/home/
// MissionsSection.tsx, cada hora) y «Lo quiero» lleva a su compra. LOS DEMÁS SON SIMULADOS (nombres, precios y
// características de ejemplo) y llevan a contacto.
import { orderHref, whmcsProductCart } from '@/lib/orderLinks';

// El hosting web (correo incluido) solo se contrata al año: precio al mes y esta nota debajo (lib/whmcs.ts).
const ANNUAL = 'Contratación anual';

export type MisionId = 'web' | 'correo' | 'seguridad';
export type Link = { label: string; href: string };

export type Plan = {
  pid?: number;            // producto de WHMCS (precio y compra reales)
  name: string;
  tag?: string;            // etiqueta («Nuevo», «Recomendado»…)
  text: string;
  price: number;           // € sin IVA
  from?: boolean;          // «desde»
  unit: string;            // «/mes», «/buzón al mes»…
  note?: string;           // línea pequeña en gris bajo el precio («Contratación anual» en el hosting web)
  features: string[];
  cta: Link;
  featured?: boolean;      // el plan destacado de la pareja
};

export type Mision = {
  id: MisionId;
  accent: string;          // color de la misión (punto de la tarjeta, flecha, plan destacado)
  soft: string;            // el mismo color, muy claro (fondos de etiquetas y botones)
  card: { title: string; text: string };
  short: string;           // nombre corto (pastillas del panel en móvil)
  video: { src: string; poster: string; label: string };
  detail: { eyebrow: string; title: string[]; highlight: string; text: string; more: Link };
  plans: [Plan, Plan];
};

export const misiones = {
  eyebrow: 'Cloudy te ayuda',
  title: 'Más formas de',
  highlight: 'crecer',
  more: 'Ver planes',
  close: 'Volver a las misiones',
  note: 'Precios sin IVA.',
  items: [
    {
      id: 'web',
      accent: '#23a9a3',
      soft: '#dff3f1',
      card: { title: 'Páginas web', text: 'A medida en WordPress o lista en minutos con inteligencia artificial.' },
      short: 'Web',
      video: { src: '/mascota/cloudy-working.mp4', poster: '/mascota/cloudy-working.webp', label: 'Cloudy, con cascos, trabaja en su portátil' },
      detail: {
        eyebrow: 'Misión 01 · Páginas web',
        title: ['Tu web,', 'lista para'],
        highlight: 'despegar',
        text: 'Cloudy ya se ha puesto los cascos. Elige cómo quieres tu web: diseñada a medida en WordPress o creada con inteligencia artificial en tiempo récord.',
        more: { label: 'Descubre nuestras páginas web', href: '/paginas-web/' },
      },
      plans: [
        {
          name: 'Web WordPress',
          tag: 'A medida',
          text: 'Diseño propio, fácil de editar y preparada para crecer contigo.',
          price: 39, from: true, unit: '/mes',
          features: ['Diseño personalizado con tu marca', 'Hasta 6 secciones y blog', 'Hosting, dominio y SSL incluidos', 'SEO inicial y formulario de contacto', 'Formación para editarla tú'],
          cta: { label: 'La quiero', href: '/contacto/' },
          featured: true,
        },
        {
          name: 'Web IA',
          tag: 'Nuevo',
          text: 'Cuéntanos tu negocio y la IA crea tu web en minutos.',
          price: 14.9, unit: '/mes',
          features: ['Web generada con IA para tu negocio', 'Textos e imágenes creados para ti', 'Editor visual muy sencillo', 'Hosting, dominio y SSL incluidos', 'Online en 24 horas'],
          cta: { label: 'Crear mi web IA', href: '/contacto/' },
        },
      ],
    },
    {
      id: 'correo',
      accent: '#5b7bfb',
      soft: '#e6ebff',
      card: { title: 'Correo electrónico', text: 'Correo profesional con tu dominio, sin spam y en todos tus dispositivos.' },
      short: 'Correo',
      video: { src: '/mascota/cloudy-email.mp4', poster: '/mascota/cloudy-email.webp', label: 'Cloudy lanza un avión de papel entre un montón de sobres' },
      detail: {
        eyebrow: 'Misión 02 · Correo electrónico',
        title: ['Correo', 'profesional'],
        highlight: 'sin líos',
        text: 'Escribe desde tu@tuempresa.com, olvídate del spam y lleva tu correo en el móvil, la tableta y el ordenador. Cloudy se encarga de que tus mensajes despeguen.',
        more: { label: 'Guías para configurar tu correo', href: '/academy/correo/' },
      },
      // Reales (WHMCS): «Correo» (297) y el hosting S (298), que suma la web al correo
      plans: [
        {
          pid: 297,
          name: 'Solo Correo',
          text: 'Tu correo profesional, con tu dominio.',
          price: 2.5, unit: '/mes',
          features: ['50 GB de espacio en disco', '10 cuentas de correo', 'Transferencia ilimitada', 'Antispam y webmail'],
          note: ANNUAL, cta: { label: 'Lo quiero', href: whmcsProductCart(297, 'annually') },
        },
        {
          pid: 298,
          name: 'Plan S',
          tag: 'Web + correo',
          text: 'Tu web y tu correo en el mismo plan.',
          price: 7.99, unit: '/mes',
          features: ['5 webs', '20 GB de disco NVMe', '20 cuentas de correo', 'Certificado SSL gratis', 'Copias de seguridad diarias'],
          note: ANNUAL, cta: { label: 'Lo quiero', href: whmcsProductCart(298, 'annually') },
          featured: true,
        },
      ],
    },
    {
      id: 'seguridad',
      accent: '#e1603e',
      soft: '#fdebe4',
      card: { title: 'Seguridad', text: 'SSL, copias de seguridad y tus datos protegidos en servidores en España.' },
      short: 'Seguridad',
      video: { src: '/mascota/cloudy-shield.mp4', poster: '/mascota/cloudy-shield.webp', label: 'Cloudy sostiene un escudo con un check de verificado' },
      detail: {
        eyebrow: 'Misión 03 · Seguridad',
        title: ['Tus datos,', 'siempre'],
        highlight: 'protegidos',
        text: 'Certificados SSL, copias de seguridad diarias, correo protegido contra el spam y servidores en España. Cloudy levanta el escudo para que tu web y tu información estén siempre a salvo.',
        more: { label: 'Ciberseguridad', href: '/seguridad/' },
      },
      plans: [
        {
          name: 'Seguridad Esencial',
          text: 'Lo básico para que tu web sea de confianza.',
          price: 9.9, unit: '/mes',
          features: ['Certificado SSL gratis', 'Copias de seguridad semanales', 'Antispam en tu correo', 'Servidores en España'],
          cta: { label: 'La quiero', href: '/contacto/' },
        },
        {
          name: 'Seguridad Pro',
          tag: 'Recomendado',
          text: 'Vigilancia continua y copias diarias.',
          price: 29, unit: '/mes',
          features: ['Todo lo de Esencial', 'Copias de seguridad diarias', 'Monitorización del servicio', 'Restauración si algo sale mal', '99,95 % de disponibilidad'],
          cta: { label: 'La quiero', href: '/contacto/' },
          featured: true,
        },
      ],
    },
  ] satisfies Mision[],
};

/** «desde 14,90 €»: el precio más bajo de la misión (resumen en la tarjeta) */
export const desde = (m: Mision) => Math.min(...m.plans.map(p => p.price));
export const euros = (n: number) =>
  new Intl.NumberFormat('es-ES', { minimumFractionDigits: Number.isInteger(n) ? 0 : 2, maximumFractionDigits: 2 }).format(n);

/** pid de WHMCS de los planes reales de las misiones */
export const livePids = (items: readonly Mision[]) => items.flatMap(m => m.plans.flatMap(p => (p.pid ? [p.pid] : [])));

/** Misiones con el precio de WHMCS en sus planes reales y «Lo quiero» a la compra de la web si está activa. */
export function withLive(items: readonly Mision[], prices: ReadonlyMap<number, number>, checkout: boolean): Mision[] {
  return items.map(m => ({
    ...m,
    plans: m.plans.map(p => (p.pid ? { ...p, price: prices.get(p.pid) ?? p.price, cta: { ...p.cta, href: orderHref(p.cta.href, checkout) } } : p)) as Mision['plans'],
  }));
}
