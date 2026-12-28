// Hosting: vista general (/hosting/) y páginas de cada tipo (las del desplegable «Hosting» del menú).
// Diseño «enmarcado»: filas separadas por líneas grises a todo el ancho y puntos negros en las uniones con los
// raíles verticales (ver components/hosting/). Los datos salen de lo que ya dice la web: planes de WHMCS (que se
// leen en vivo), página de Ciberseguridad (SSL, copias diarias, data center, disponibilidad), la antigua /hosting/
// (migración gratuita) y la sección «Hosting para IA» de la home. Sin promesas que no podamos cumplir: lo que no
// sabemos (precios de GPU, sistemas operativos…) se deja «bajo propuesta» o fuera.

export type Tone = 'web' | 'vps' | 'ia' | 'wp' | 'woo' | 'node';
export type MockKind = 'web' | 'vps' | 'ia' | 'wordpress' | 'woocommerce' | 'node' | 'migration' | 'stats' | 'stack' | 'jelly';
export type IconKey =
  | 'lock' | 'backup' | 'move' | 'server' | 'speed' | 'support' | 'infinity' | 'chip' | 'gpu' | 'shield'
  | 'disk' | 'terminal' | 'globe' | 'cart' | 'code' | 'api' | 'database' | 'gauge' | 'wrench' | 'spark';
export type Link = { label: string; href: string };
export type Feature = { icon: IconKey; title: string; text: string };
export type Mock = { kind: MockKind; bubble?: string; jelly?: 'web' | 'cloud' | 'chip'; stats?: { value: string; label: string }[] };
export type PlanKind = 'web' | 'vps';

export type HostingProduct = {
  slug: string;
  path: string;
  tone: Tone;
  card: { title: string; text: string; jelly: 'web' | 'cloud' | 'chip' };   // tarjeta en «Otros tipos de hosting»
  meta: { title: string; description: string };
  hero: { eyebrow: string; title: string; subtitle: string; text: string; cta: Link; secondary?: Link; mock: Mock };
  plans?: { kind: PlanKind; title: string; subtitle: string; noMail?: true };   // noMail: sin el plan de solo correo
  steps?: { title: string; subtitle: string; items: { title: string; text: string }[] };
  features: { title: string; subtitle: string; items: Feature[] };
  highlight: { eyebrow: string; title: string; subtitle: string; text: string; points?: string[]; link?: Link; mock: Mock };
  faq: { q: string; a: string }[];
  cta: { title: string; subtitle: string; button: Link; secondary?: Link };
};

const contact: Link = { label: 'Habla con nosotros', href: '/contacto/' };
const ticket: Link = { label: 'o abre un ticket', href: '/panel/soporte/nuevo/' };

// ---------------------------------------------------------------- páginas de cada tipo
export const hostingWeb: HostingProduct = {
  slug: 'hosting-web',
  path: '/hosting-web/',
  tone: 'web',
  card: { title: 'Hosting Web', text: 'Para tu web, tu blog o tu tienda online.', jelly: 'web' },
  meta: {
    title: 'Hosting web rápido y seguro | Cloudin',
    description: 'Hosting web con SSL gratis, copias de seguridad diarias, migración gratuita y servidores en España. Elige tu plan y lanza tu web hoy.',
  },
  hero: {
    eyebrow: 'Hosting Web',
    title: 'Hosting web,',
    subtitle: 'rápido y seguro para tu negocio.',
    text: 'Todo lo que necesita tu página web, tu blog o tu tienda online: SSL gratis, copias de seguridad diarias y servidores en España. Y si ya tienes web en otro proveedor, te la migramos gratis.',
    cta: { label: 'Ver planes', href: '#planes' },
    secondary: { label: 'Te migramos la web', href: '/contacto/' },
    mock: { kind: 'web', bubble: '¿Mi web ya está online?' },
  },
  plans: { kind: 'web', title: 'Planes de hosting web,', subtitle: 'todos con SSL gratis y dominio incluido.' },
  features: {
    title: 'Todo incluido,',
    subtitle: 'para que solo pienses en tu web.',
    items: [
      { icon: 'lock', title: 'SSL gratis', text: 'Certificados ilimitados y gratuitos: tu web y los datos de tus visitantes viajan cifrados.' },
      { icon: 'backup', title: 'Copias diarias', text: 'Copias de seguridad automáticas cada día en todos los planes.' },
      { icon: 'move', title: 'Migración gratuita', text: '¿Tienes la web en otro proveedor? Deja la migración en nuestras manos.' },
      { icon: 'server', title: 'Servidores en España', text: 'Tu web se aloja en nuestro data center en España, cerca de tus clientes.' },
      { icon: 'infinity', title: 'Tráfico ilimitado', text: 'Sin sustos cuando tu web empieza a recibir más visitas.' },
      { icon: 'support', title: 'Soporte técnico', text: 'Un equipo que te ayuda cuando lo necesitas, desde tu panel de cliente.' },
    ],
  },
  highlight: {
    eyebrow: 'Migración gratuita',
    title: 'Cambia de hosting,',
    subtitle: 'sin tocar una línea.',
    text: 'Si tu web está en otro proveedor, nosotros la traemos: copiamos tus archivos y tus bases de datos, lo comprobamos todo y te avisamos cuando esté lista para apuntar tu dominio.',
    points: ['Archivos y bases de datos', 'Comprobación antes del cambio', 'Te avisamos cuando está lista'],
    link: { label: 'Pide tu migración', href: '/contacto/' },
    mock: { kind: 'migration' },
  },
  faq: [
    { q: '¿Qué es el hosting web?', a: 'Es el servicio que guarda los archivos de tu web en un servidor conectado a internet, para que cualquiera pueda verla al escribir tu dominio.' },
    { q: '¿Incluye dominio?', a: 'Sí, los planes de hosting web incluyen dominio gratis. Si ya tienes uno, puedes usarlo.' },
    { q: '¿Hacéis copias de seguridad?', a: 'Sí: diarias y automáticas en todos los planes de hosting.' },
    { q: '¿Me ayudáis a cambiarme desde otro proveedor?', a: 'Sí. La migración es gratuita: escríbenos y nos encargamos de traer tu web.' },
  ],
  cta: { title: '¿Empezamos con tu web?', subtitle: 'Elige tu plan o cuéntanos tu proyecto.', button: { label: 'Ver planes', href: '#planes' }, secondary: { label: 'o habla con nosotros', href: '/contacto/' } },
};

export const hostingVps: HostingProduct = {
  slug: 'hosting-vps',
  path: '/hosting-vps/',
  tone: 'vps',
  card: { title: 'Hosting VPS', text: 'Para apps, webs con mucho tráfico o control total.', jelly: 'cloud' },
  meta: {
    title: 'Hosting VPS con recursos reservados | Cloudin',
    description: 'Servidores VPS con procesador, memoria y almacenamiento reservados para ti, instalación y configuración incluidas y servidores en España.',
  },
  hero: {
    eyebrow: 'Hosting VPS',
    title: 'Hosting VPS,',
    subtitle: 'un servidor con recursos solo para ti.',
    text: 'Procesador, memoria y almacenamiento reservados para tus aplicaciones, tus webs con mucho tráfico o tus entornos de trabajo. Tú decides qué instalar; nosotros te lo dejamos listo.',
    cta: { label: 'Ver planes', href: '#planes' },
    secondary: { label: 'Te ayudamos a elegir', href: '/contacto/' },
    mock: { kind: 'vps', bubble: '¿Cuánta memoria nos queda?' },
  },
  plans: { kind: 'vps', title: 'Planes VPS,', subtitle: 'elige la potencia que necesitas.' },
  features: {
    title: 'Potencia y control,',
    subtitle: 'sin compartir recursos.',
    items: [
      { icon: 'chip', title: 'Recursos reservados', text: 'La CPU y la memoria de tu VPS son tuyas: no dependen de lo que hagan otras webs.' },
      { icon: 'terminal', title: 'Control total', text: 'Instala tus aplicaciones, tus versiones y tu configuración, como en tu propia máquina.' },
      { icon: 'wrench', title: 'Instalación incluida', text: 'Instalamos y configuramos tu servidor para que empieces a trabajar desde el primer día.' },
      { icon: 'gauge', title: 'Monitorización', text: 'En nuestros servidores gestionados vigilamos el servicio y nos ocupamos del mantenimiento mensual.' },
      { icon: 'server', title: 'Servidores en España', text: 'Tus datos se quedan en nuestro data center en España.' },
      { icon: 'support', title: 'Soporte técnico', text: 'Te acompañamos con cualquier duda desde tu panel de cliente.' },
    ],
  },
  highlight: {
    eyebrow: 'Gestionado',
    title: 'Te lo dejamos listo,',
    subtitle: 'y lo vigilamos contigo.',
    text: 'Instalamos y configuramos tu VPS. En nuestros servidores gestionados vigilamos el servicio y nos ocupamos del mantenimiento mensual y de las restauraciones, para que tú te dediques a tu proyecto.',
    link: { label: 'Cuéntanos qué necesitas', href: '/contacto/' },
    mock: { kind: 'stats', stats: [{ value: '99,95 %', label: 'de disponibilidad' }, { value: 'España', label: 'nuestro data center' }, { value: 'Mensual', label: 'mantenimiento en gestionados' }] },
  },
  faq: [
    { q: '¿Qué diferencia hay entre hosting web y VPS?', a: 'En el hosting web compartes servidor con otras webs y nosotros lo gestionamos todo. En un VPS tienes recursos reservados y control total sobre lo que instalas.' },
    { q: '¿Me ayudáis a configurarlo?', a: 'Sí. Instalamos y configuramos tu servidor para que empieces a trabajar desde el primer día.' },
    { q: '¿Dónde están los servidores?', a: 'En nuestro data center en España.' },
    { q: '¿Qué VPS elijo?', a: 'Depende de lo que vayas a ejecutar. Cuéntanos tu proyecto y te recomendamos la potencia adecuada.' },
  ],
  cta: { title: '¿Necesitas más potencia?', subtitle: 'Te ayudamos a elegir tu VPS.', button: { label: 'Ver planes', href: '#planes' }, secondary: { label: 'o habla con nosotros', href: '/contacto/' } },
};

export const hostingGpu: HostingProduct = {
  slug: 'hosting-gpu',
  path: '/hosting-gpu/',
  tone: 'ia',
  card: { title: 'Hosting GPU para IA', text: 'Para entrenar y servir tus modelos de IA.', jelly: 'chip' },
  meta: {
    title: 'Hosting GPU para inteligencia artificial | Cloudin',
    description: 'Servidores con GPU para entrenar, ajustar y poner a trabajar tus modelos de IA en privado: tus datos se quedan en tu servidor.',
  },
  hero: {
    eyebrow: 'Hosting IA · GPU',
    title: 'Hosting GPU,',
    subtitle: 'para entrenar y servir tu propia IA.',
    text: 'Servidores con GPU para entrenar, ajustar y poner a trabajar tus modelos de inteligencia artificial. Tú eliges el modelo y tus datos se quedan en tu servidor.',
    cta: { label: 'Quiero mi hosting IA', href: '/contacto/' },
    secondary: { label: 'Cómo empezamos', href: '#pasos' },
    mock: { kind: 'ia', bubble: 'Resume este contrato en tres puntos' },
  },
  steps: {
    title: 'Cómo empezamos,',
    subtitle: 'en tres pasos.',
    items: [
      { title: 'Nos cuentas tu proyecto', text: 'Qué quieres hacer con la IA, qué modelo te interesa y cuántas personas o sistemas lo van a usar.' },
      { title: 'Elegimos la máquina contigo', text: 'Te proponemos la GPU y los recursos que necesita tu caso, sin pagar de más.' },
      { title: 'La ponemos en marcha', text: 'Tu chatbot, tu agente o tu API, con tu dominio y SSL, listos para producción.' },
    ],
  },
  features: {
    title: 'Tu IA,',
    subtitle: 'en tu servidor y a tu manera.',
    items: [
      { icon: 'gpu', title: 'Potencia GPU', text: 'Aceleración para entrenar y para responder rápido.' },
      { icon: 'lock', title: 'Tu IA, en privado', text: 'Modelos abiertos en tu servidor: tus datos no salen de él.' },
      { icon: 'spark', title: 'Tú eliges el modelo', text: 'Usa el modelo abierto que mejor encaje con tu caso y ajústalo con tus datos.' },
      { icon: 'api', title: 'Lista para producción', text: 'Tu chatbot, agente o API con dominio y SSL.' },
      { icon: 'wrench', title: 'Puesta en marcha', text: 'Elegimos contigo la máquina y la dejamos funcionando.' },
      { icon: 'support', title: 'Te acompañamos', text: 'Soporte técnico para que tu proyecto de IA no se quede a medias.' },
    ],
  },
  highlight: {
    eyebrow: 'Privacidad',
    title: 'Tus datos, en tu servidor,',
    subtitle: 'no en la nube de otros.',
    text: 'Con un modelo abierto en tu propia máquina, tus documentos, tus clientes y tus conversaciones no viajan a servicios de terceros. Ideal para empresas que no pueden permitirse exponer su información.',
    points: ['Modelos abiertos', 'Sin enviar datos a terceros', 'Con tu dominio y SSL'],
    link: { label: 'Quiero mi hosting IA', href: '/contacto/' },
    mock: { kind: 'jelly', jelly: 'chip' },
  },
  faq: [
    { q: '¿Qué puedo hacer con un servidor GPU?', a: 'Entrenar o ajustar modelos de IA y ponerlos a trabajar: un chatbot para tus clientes, un agente interno o una API para tus aplicaciones.' },
    { q: '¿Mis datos salen del servidor?', a: 'No, si usas un modelo abierto en tu servidor: tus datos se quedan en él.' },
    { q: '¿Cuánto cuesta?', a: 'Depende de la GPU y de los recursos que necesites. Cuéntanos tu proyecto y te preparamos una propuesta.' },
  ],
  cta: { title: '¿Ponemos tu IA a trabajar?', subtitle: 'Cuéntanos tu idea y te proponemos la máquina.', button: { label: 'Quiero mi hosting IA', href: '/contacto/' }, secondary: ticket },
};

export const hostingNode: HostingProduct = {
  slug: 'hosting-nodejs',
  path: '/hosting-nodejs/',
  tone: 'node',
  card: { title: 'Hosting Node.js', text: 'Despliega y escala tus aplicaciones Node.js.', jelly: 'cloud' },
  meta: {
    title: 'Hosting Node.js para tus aplicaciones | Cloudin',
    description: 'Despliega tu API, tu backend o tu aplicación Node.js en un VPS con recursos reservados, tu dominio y SSL. Te ayudamos a dejarla en marcha.',
  },
  hero: {
    eyebrow: 'Hosting Node.js',
    title: 'Hosting Node.js,',
    subtitle: 'despliega y escala tus apps.',
    text: 'Pon en marcha tu API, tu backend o tu aplicación en tiempo real en un VPS con recursos reservados, con tu dominio y SSL. Tu código, tus versiones y tu forma de desplegar.',
    cta: { label: 'Ver planes', href: '#planes' },
    secondary: { label: 'Te ayudamos a desplegar', href: '/contacto/' },
    mock: { kind: 'node', bubble: '¿La API ya está en producción?' },
  },
  plans: { kind: 'vps', title: 'Servidores para tus apps,', subtitle: 'VPS con recursos reservados.' },
  features: {
    title: 'Hecho para desarrolladores,',
    subtitle: 'sin las limitaciones de un hosting compartido.',
    items: [
      { icon: 'code', title: 'Tu versión de Node.js', text: 'Instala la versión que necesita tu proyecto y actualízala cuando quieras.' },
      { icon: 'terminal', title: 'Acceso completo', text: 'Tu servidor, tus herramientas: despliega como lo haces en tu máquina.' },
      { icon: 'database', title: 'Tu base de datos', text: 'Instala la que use tu app junto a ella, en el mismo servidor.' },
      { icon: 'globe', title: 'Dominio y SSL', text: 'Publica tu app con tu dominio y tráfico cifrado.' },
      { icon: 'chip', title: 'Recursos reservados', text: 'CPU y memoria solo para tu aplicación.' },
      { icon: 'support', title: 'Te ayudamos', text: 'Te acompañamos a dejar tu aplicación funcionando en producción.' },
    ],
  },
  highlight: {
    eyebrow: 'Despliegue',
    title: 'Del primer push,',
    subtitle: 'a producción.',
    text: 'Sube tu código, instala dependencias y arranca tu aplicación como en tu máquina, pero en un servidor que está siempre encendido y con tu dominio. Si te atascas, te ayudamos a dejarlo configurado.',
    points: ['Tu flujo de despliegue', 'Siempre encendido', 'Con tu dominio y SSL'],
    link: { label: 'Cuéntanos tu proyecto', href: '/contacto/' },
    mock: { kind: 'jelly', jelly: 'cloud' },
  },
  faq: [
    { q: '¿Puedo usar cualquier versión de Node.js?', a: 'Sí. En tu VPS instalas la versión que necesite tu proyecto.' },
    { q: '¿Me ayudáis a desplegar mi aplicación?', a: 'Sí. Instalamos y configuramos tu servidor y te ayudamos a dejar tu aplicación en marcha.' },
    { q: '¿Puedo usar mi dominio?', a: 'Sí, publica tu aplicación con tu dominio y SSL.' },
  ],
  cta: { title: '¿Desplegamos tu app?', subtitle: 'Elige tu servidor o cuéntanos qué necesitas.', button: { label: 'Ver planes', href: '#planes' }, secondary: { label: 'o habla con nosotros', href: '/contacto/' } },
};

export const hostingWordpress: HostingProduct = {
  slug: 'hosting-wordpress',
  path: '/hosting-wordpress/',
  tone: 'wp',
  card: { title: 'Hosting WordPress', text: 'Optimizado para que tu WordPress vuele.', jelly: 'web' },
  meta: {
    title: 'Hosting WordPress rápido y seguro | Cloudin',
    description: 'Hosting para WordPress con SSL gratis, copias de seguridad diarias, migración gratuita de tu web y servidores en España.',
  },
  hero: {
    eyebrow: 'Hosting WordPress',
    title: 'Hosting WordPress,',
    subtitle: 'optimizado para que tu web vuele.',
    text: 'Alojamiento pensado para WordPress: PHP y bases de datos MySQL listos, SSL gratis, copias de seguridad diarias y migración gratuita de tu web actual.',
    cta: { label: 'Ver planes', href: '#planes' },
    secondary: { label: 'Migra tu WordPress', href: '/contacto/' },
    mock: { kind: 'wordpress', bubble: '¿Por qué carga tan rápido?' },
  },
  plans: { kind: 'web', title: 'Planes para WordPress,', subtitle: 'con PHP, MySQL y SSL gratis.', noMail: true },
  features: {
    title: 'Tu WordPress,',
    subtitle: 'en buenas manos.',
    items: [
      { icon: 'code', title: 'Listo para WordPress', text: 'PHP y bases de datos MySQL incluidos en todos los planes.' },
      { icon: 'lock', title: 'SSL gratis', text: 'Tu WordPress con candado desde el primer día.' },
      { icon: 'backup', title: 'Copias diarias', text: 'En todos los planes, por si un plugin se tuerce.' },
      { icon: 'move', title: 'Migración gratuita', text: 'Traemos tu WordPress desde tu proveedor actual.' },
      { icon: 'speed', title: 'Servidores rápidos', text: 'Una web rápida mejora tu posicionamiento y la experiencia de tus visitas.' },
      { icon: 'support', title: 'Soporte técnico', text: 'Te ayudamos con cualquier duda desde tu panel de cliente.' },
    ],
  },
  highlight: {
    eyebrow: 'Migración gratuita',
    title: 'Trae tu WordPress,',
    subtitle: 'nosotros lo mudamos.',
    text: 'Copiamos tus archivos, tu base de datos y tus plugins, comprobamos que todo funciona y te avisamos cuando puedas apuntar tu dominio. Sin pérdidas y sin parar tu web.',
    points: ['Archivos, base de datos y plugins', 'Comprobación antes del cambio', 'Te avisamos cuando está lista'],
    link: { label: 'Pide tu migración', href: '/contacto/' },
    mock: { kind: 'migration' },
  },
  faq: [
    { q: '¿Puedo instalar WordPress en cualquier plan?', a: 'Sí: todos los planes de hosting web incluyen PHP y bases de datos MySQL. Si lo prefieres, te ayudamos a instalarlo.' },
    { q: '¿Me migráis mi WordPress?', a: 'Sí, la migración es gratuita. Escríbenos y nos encargamos.' },
    { q: '¿Qué plan elijo?', a: 'El Plan S va bien para empezar: hasta 5 webs con 20 GB de disco NVMe. El Plan M y el Plan L tienen webs y cuentas de correo ilimitadas, con 50 y 100 GB. Todos llevan copias de seguridad diarias.' },
  ],
  cta: { title: '¿Llevamos tu WordPress?', subtitle: 'Elige tu plan y te lo migramos gratis.', button: { label: 'Ver planes', href: '#planes' }, secondary: { label: 'o habla con nosotros', href: '/contacto/' } },
};

export const hostingWoo: HostingProduct = {
  slug: 'hosting-woocommerce',
  path: '/hosting-woocommerce/',
  tone: 'woo',
  card: { title: 'Hosting WooCommerce', text: 'Tu tienda online rápida y segura.', jelly: 'web' },
  meta: {
    title: 'Hosting WooCommerce para tu tienda online | Cloudin',
    description: 'Hosting para tiendas WooCommerce con SSL para tus pagos, copias de seguridad diarias, migración gratuita y servidores en España.',
  },
  hero: {
    eyebrow: 'Hosting WooCommerce',
    title: 'Hosting WooCommerce,',
    subtitle: 'tu tienda online rápida y segura.',
    text: 'Vende con WooCommerce sobre un alojamiento con SSL para tus pagos, copias de seguridad diarias y servidores en España. Para que tu tienda esté abierta siempre.',
    cta: { label: 'Ver planes', href: '#planes' },
    secondary: { label: 'Migra tu tienda', href: '/contacto/' },
    mock: { kind: 'woocommerce', bubble: '¡Ha entrado otro pedido!' },
  },
  plans: { kind: 'web', title: 'Planes para tu tienda,', subtitle: 'con SSL gratis y copias de seguridad diarias.', noMail: true },
  features: {
    title: 'Una tienda que vende,',
    subtitle: 'también mientras duermes.',
    items: [
      { icon: 'lock', title: 'Pagos seguros', text: 'SSL gratis para que tus clientes compren con el candado activo.' },
      { icon: 'backup', title: 'Copias diarias', text: 'Tus pedidos y tus productos a salvo cada día, en todos los planes.' },
      { icon: 'speed', title: 'Carga rápida', text: 'Servidores de alto rendimiento: cada segundo cuenta en una tienda.' },
      { icon: 'move', title: 'Migración gratuita', text: 'Traemos tu tienda desde tu proveedor actual.' },
      { icon: 'server', title: 'Servidores en España', text: 'Cerca de tus clientes, en nuestro data center en España.' },
      { icon: 'support', title: 'Soporte técnico', text: 'Te ayudamos a que tu tienda no pare.' },
    ],
  },
  highlight: {
    eyebrow: 'Rendimiento',
    title: 'Cada visita cuenta,',
    subtitle: 'y cada segundo de carga también.',
    text: 'Una tienda que carga rápido vende más y posiciona mejor. Alojamos tu WooCommerce en servidores de alto rendimiento, con SSL y copias de seguridad, para que te ocupes de vender.',
    link: { label: 'Cuéntanos tu tienda', href: '/contacto/' },
    mock: { kind: 'stats', stats: [{ value: '99,95 %', label: 'de disponibilidad' }, { value: 'SSL', label: 'gratis en todos los planes' }, { value: 'Diarias', label: 'copias de seguridad' }] },
  },
  faq: [
    { q: '¿Puedo usar WooCommerce en cualquier plan?', a: 'Sí, todos los planes incluyen PHP y bases de datos MySQL. Para una tienda con muchos productos te recomendamos el Plan M o el Plan L.' },
    { q: '¿Los pagos son seguros?', a: 'Tu tienda tiene SSL gratis, así que los datos viajan cifrados. El cobro lo gestiona tu pasarela de pago.' },
    { q: '¿Me migráis mi tienda?', a: 'Sí, la migración es gratuita.' },
  ],
  cta: { title: '¿Abrimos tu tienda?', subtitle: 'Elige tu plan o cuéntanos tu proyecto.', button: { label: 'Ver planes', href: '#planes' }, secondary: { label: 'o habla con nosotros', href: '/contacto/' } },
};

export const hostingProducts = [hostingWeb, hostingVps, hostingGpu, hostingNode, hostingWordpress, hostingWoo];

// ---------------------------------------------------------------- vista general /hosting/
export type OverviewSection = {
  id: string;
  tone: Tone;
  nav: { label: string; jelly: 'web' | 'cloud' | 'chip' };
  eyebrow: string;
  title: string;
  subtitle: string;
  text: string;
  priceFrom?: PlanKind;          // «Desde X €/mes» con los planes de WHMCS
  priceNote?: string;            // sin planes (IA): texto en su lugar
  link: Link;                    // página del tipo
  cta: Link;
  mock: Mock;
  features: Feature[];
  more?: { title: string; links: Link[] };   // casos de uso
};

export const hostingOverview = {
  path: '/hosting/',
  meta: {
    title: 'Hosting web, VPS y GPU para IA | Cloudin',
    description: 'Hosting para cada proyecto: hosting web con SSL y copias diarias, servidores VPS con recursos reservados y servidores GPU para tu propia IA. Servidores en España.',
  },
  hero: {
    eyebrow: 'Hosting',
    title: 'Hosting para cada proyecto,',
    subtitle: 'de tu primera web a tu propia IA.',
    text: 'Alojamiento web, servidores VPS y GPU para inteligencia artificial, en nuestro data center en España y con soporte técnico cuando lo necesitas.',
    mock: { kind: 'stack' } as Mock,
  },
  sections: [
    {
      id: 'hosting-web',
      tone: 'web',
      nav: { label: 'Hosting Web', jelly: 'web' },
      eyebrow: 'Hosting Web',
      title: 'Hosting web,',
      subtitle: 'rápido y seguro para tu web o tu tienda.',
      text: 'Todo lo que necesita tu página web, tu blog o tu tienda online: SSL gratis, copias de seguridad diarias y servidores en España. Y si ya tienes web en otro proveedor, te la migramos gratis.',
      priceFrom: 'web',
      link: { label: 'Descubre el Hosting Web', href: '/hosting-web/' },
      cta: { label: 'Ver planes', href: '/hosting-web/#planes' },
      mock: { kind: 'web', bubble: '¿Mi web ya está online?' },
      features: [
        { icon: 'lock', title: 'SSL gratis', text: 'Certificados ilimitados en todos los planes.' },
        { icon: 'backup', title: 'Copias diarias', text: 'Automáticas, en todos los planes.' },
        { icon: 'move', title: 'Migración gratuita', text: 'Traemos tu web desde tu proveedor actual.' },
      ],
      more: { title: 'Casos de uso', links: [{ label: 'Hosting WordPress', href: '/hosting-wordpress/' }, { label: 'Hosting WooCommerce', href: '/hosting-woocommerce/' }] },
    },
    {
      id: 'hosting-vps',
      tone: 'vps',
      nav: { label: 'Hosting VPS', jelly: 'cloud' },
      eyebrow: 'Hosting VPS',
      title: 'Hosting VPS,',
      subtitle: 'recursos reservados para proyectos que piden más.',
      text: 'Un servidor virtual con procesador, memoria y almacenamiento solo para ti: para tus aplicaciones, tus webs con mucho tráfico o tus entornos de trabajo. Lo instalamos y lo configuramos contigo.',
      priceFrom: 'vps',
      link: { label: 'Descubre el Hosting VPS', href: '/hosting-vps/' },
      cta: { label: 'Ver planes', href: '/hosting-vps/#planes' },
      mock: { kind: 'vps', bubble: '¿Cuánta memoria nos queda?' },
      features: [
        { icon: 'chip', title: 'Recursos reservados', text: 'CPU y memoria que no compartes con nadie.' },
        { icon: 'terminal', title: 'Control total', text: 'Instala lo que tu proyecto necesite.' },
        { icon: 'wrench', title: 'Instalación incluida', text: 'Te lo dejamos listo para trabajar.' },
      ],
      more: { title: 'Casos de uso', links: [{ label: 'Hosting Node.js', href: '/hosting-nodejs/' }] },
    },
    {
      id: 'hosting-ia',
      tone: 'ia',
      nav: { label: 'Hosting IA', jelly: 'chip' },
      eyebrow: 'Hosting IA · GPU',
      title: 'Hosting IA,',
      subtitle: 'servidores GPU para tu propia inteligencia artificial.',
      text: 'Servidores con GPU para entrenar, ajustar y poner a trabajar tus modelos de IA. Tú eliges el modelo y tus datos se quedan en tu servidor.',
      priceNote: 'Bajo propuesta, según tu proyecto',
      link: { label: 'Descubre el Hosting GPU', href: '/hosting-gpu/' },
      cta: { label: 'Quiero mi hosting IA', href: '/contacto/' },
      mock: { kind: 'ia', bubble: 'Resume este contrato en tres puntos' },
      features: [
        { icon: 'gpu', title: 'Potencia GPU', text: 'Aceleración para entrenar y responder rápido.' },
        { icon: 'lock', title: 'Tu IA, en privado', text: 'Modelos abiertos en tu servidor: tus datos no salen.' },
        { icon: 'api', title: 'Lista para producción', text: 'Tu chatbot, agente o API con dominio y SSL.' },
      ],
    },
  ] satisfies OverviewSection[],
  guide: {
    title: '¿Cuál elijo?',
    subtitle: 'Depende de lo que vayas a construir.',
    items: [
      { tag: 'Web', title: 'Una web, un blog o una tienda', text: 'El hosting web lo tiene todo listo: tú subes tu web y nosotros nos ocupamos del servidor.', link: { label: 'Hosting Web', href: '/hosting-web/' } },
      { tag: 'VPS', title: 'Aplicaciones y mucho tráfico', text: 'Si necesitas recursos reservados o instalar tus propias herramientas, un VPS te da el control.', link: { label: 'Hosting VPS', href: '/hosting-vps/' } },
      { tag: 'IA', title: 'Tu propia inteligencia artificial', text: 'Para entrenar o servir modelos con tus datos en privado, un servidor con GPU.', link: { label: 'Hosting GPU', href: '/hosting-gpu/' } },
    ],
  },
  cta: { title: '¿Hablamos de tu proyecto?', subtitle: 'Te ayudamos a elegir el hosting que necesitas.', button: contact, secondary: ticket },
};
