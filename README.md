# cloudin.pro · réplica en Next.js

Réplica 1:1 de https://cloudin.pro (WordPress + Elementor, tema Hub) en **Next.js 15 (App Router) + React 19 + TypeScript estricto**. Todas las páginas públicas se prerenderizan (SSG). Desde el 2026-12-19 la app corre con servidor (Vercel) porque incluye el **panel de cliente** (`/panel/`), el acceso y la compra: ver «Panel de cliente» más abajo.

Documentos del proyecto:

- [INVENTARIO.md](INVENTARIO.md): inventario de la Fase 1 (URLs, recursos, tokens, interacciones).
- [NOTAS.md](NOTAS.md): rarezas del original replicadas tal cual, decisiones y desviaciones.
- [VERIFICACION.md](VERIFICACION.md): resultado de la comparación píxel a píxel (URL × ancho × % de diferencia).

## Requisitos

- Node.js 20 o superior (probado con 22.22)
- npm 10

## Arrancar en local

```bash
npm install
npm run dev          # http://localhost:3000
```

## Compilar y servir

```bash
npm run build        # .next/ (páginas públicas estáticas + panel dinámico)
npm run typecheck    # TypeScript estricto, sin emitir
npm run lint         # ESLint (Next + TypeScript)
npm test             # Vitest
npm start            # next start en http://localhost:3000
sh tools/serve.sh    # compila y sirve en :3000 (PORT=3100 para otro puerto; SKIP_BUILD=1 sin compilar)
```

Antes era una exportación estática (`out/`); ahora `next build` prerenderiza las mismas 89 URL públicas como estáticas y solo `/panel`, el acceso, la compra y `/api` son dinámicos (NOTAS.md, punto 43).

## Desplegar

Vercel, conectado al repositorio: cada push despliega. Variables de entorno en «Panel de cliente».

- Las URLs terminan en `/` (`trailingSlash: true`).
- La 404 es `app/not-found.tsx`.
- Las páginas de autor (`/blog/author/admin_cdin/` y `/blog/author/breno/`) son 301 a `/` en `next.config.ts`, como en el original.
- `/sitemap.xml` se sirve tal cual (copia de `sitemap_index.xml`).
- El vídeo `/cloudin-hosting.mp4` pesa 69 MB, igual que en el original.

## Estructura

```
app/                    Rutas. layout.tsx = <html> y fuentes
  (site)/               Web pública (layout con header, footer, GA4 y Olabrain). Las URL no llevan «(site)»
    page.tsx            Home (componentes escritos a mano)
    academy/            Academy (Centro de Ayuda): portada, temas, guías y buscador
    <ruta>/page.tsx     Resto de páginas (generadas por tools/gen-routes.mjs)
    iniciar-sesion/ registro/ recuperar/   Acceso al panel
    comprar/            Proceso de compra
  panel/                Panel de cliente (/panel/)
  api/                  /api/sesion/ y /api/auth/salir/
server/                 Servidor del panel: base de datos, acceso, guardas, proveedores (WHMCS, Plesk…)
components/
  layout/               Header, Footer, indicador «scroll», revelado al hacer scroll
  home/                 Una sección por componente (hero, pestañas, carrusel, partners…)
  academy/              Vistas de Academy (portada, tema, guía, búsqueda)
  generic/              Renderizador de páginas extraídas + interacciones (acordeón, pestañas, parallax…)
content/
  global.ts             Textos y enlaces de header y footer
  home.ts               Textos de la home
  academy/              Temas, guías (una por objeto) y datos de Academy
  pages/<slug>.json     Contenido literal de cada página (textos, enlaces, imágenes)
  seo.json              title, description, canonical, robots, OG y JSON-LD de cada URL
styles/
  tokens.css            Tokens de diseño medidos en el original
  globals.css           Base común
  pages/<slug>.css      CSS de cada página, generado con los valores medidos
lib/
  seo.tsx               Metadatos y JSON-LD literales
  submitContact.ts      Envío de formularios (TODO: conectar backend)
  relativeDate.ts       Fechas relativas del blog
public/                 Recursos del original con sus rutas (wp-content/uploads/…), sitemaps y robots.txt
tools/                  Scripts de inventario (Fase 1), extracción (Fase 2) y verificación (Fase 3)
```

### Cómo se construyen las páginas

- **Header, footer y home** son componentes React escritos a mano, con CSS Modules y los valores de `styles/tokens.css`.
- **El resto de páginas** (85 URLs con maquetaciones de Elementor distintas) siguen este proceso:
  1. `tools/extract.mjs` abre el original con Chromium y guarda el árbol de contenido (textos literales, enlaces, imágenes, formularios) y los estilos **computados** en 1440, 1024, 768 y 390 px.
  2. `tools/compile-page.mjs` convierte esa extracción en `content/pages/<slug>.json` (contenido) y `styles/pages/<slug>.css` (CSS propio con esos valores, organizado en 4 media queries).
  3. `components/generic/GenericPage.tsx` lo renderiza con HTML semántico. `next/image` se usa para las imágenes y `next/link` para los enlaces internos.

  No se copia ninguna hoja de estilos de Elementor ni de Bootstrap.

Regenerar una página:

```bash
cd tools && npm install && cd ..
node tools/extract.mjs hosting         # vuelve a medir el original
node tools/compile-page.mjs hosting    # regenera content/pages/hosting.json y styles/pages/hosting.css
node tools/gen-routes.mjs hosting      # (solo si la ruta es nueva)
```

## Verificación (Fase 3)

```bash
npm run build
node tools/compare.mjs                         # todas las URLs en 4 anchos → _inventory/compare.json
node tools/compare.mjs --only=home --widths=390
node tools/landmarks.mjs home 1024             # desfase de cada texto respecto al original
node tools/nodediff.mjs hosting 1440           # desfase nodo a nodo (páginas generadas)
node tools/report.mjs                          # regenera VERIFICACION.md
```

Las capturas de la réplica se hacen en las mismas condiciones que las del original (`_inventory/screens/`):

- viewport de 1440/1024/768 × 900 y de 390 × 844;
- scroll completo para disparar lazy-load y animaciones;
- captura a página completa recortada al ancho del viewport.

## Variables de entorno

Copia `.env.example` a `.env.local` y rellena los valores (lista completa en «Panel de cliente»). Las credenciales de WHMCS se usan en `npm run build` para cargar los planes de la home y, en tiempo de ejecución, en el panel; nunca llegan al navegador. Sin ellas, el build funciona igual y la sección de planes muestra un aviso con el enlace al panel.

Los precios se actualizan al volver a compilar. Para refrescarlos solos, programa un build periódico, por ejemplo diario, en el CI o en el hosting.

## Piezas de gominola («jelly»)

`public/jelly/` contiene dos motores sin dependencias:

- **`jelly3d.js`** (WebGL2, el que se usa normalmente): la nube, la ventana y el chip de «Hosting para IA» como sólidos blandos 3D con física real (XPBD sobre una malla de tetraedros) y render con refracción, absorción por capas y sombra. Están medidas y calibradas sobre las fotos de `assets/jelly/`: en reposo el render cae exactamente sobre la foto. Se pueden arrastrar dentro de su tarjeta y, al llegar el ratón a su tarjeta, saludan con un rebote, que no se repite mientras se juega con ellas (`hop()`, parámetros en `CONFIG3D.hop`; prueba: `node tools/jelly/rebote.mjs`). Parámetros en `CONFIG3D`; formas, materiales y luz en `SHAPES`. Demo en `/jelly/3d.html`.
- **`jelly.js`** (WebGL1 + fallback CSS): animación 2D sobre las fotos recortadas. Se usa solo si no hay WebGL2. Parámetros en `CONFIG`. Demo en `/jelly/`.

El componente `components/home/JellyCloud.tsx` prueba primero el motor 3D y, si no está disponible, el 2D. Al tocar una pieza sin arrastrarla, los dos motores emiten el evento `jellypoke` (prop `onPoke`). Detalles en NOTAS.md, punto 34.

## Páginas de servicio

`/paginas-web/` y `/seguridad/` comparten la plantilla `components/servicios/ServicePage.tsx` y su contenido está en `content/servicios.ts` (encabezado con la pieza 3D, ventajas, pasos, banda, preguntas frecuentes y llamada final). Para añadir otra página de servicio basta con otro objeto `ServicePage` y una ruta en `app/`. Detalles en NOTAS.md, punto 37.

## Academy (Centro de Ayuda)

`/academy/` es el Centro de Ayuda: portada con buscador, una página por tema, una por guía y la de resultados de búsqueda, que se calcula en el navegador. Todo el contenido está en `content/academy/`:

- `categorias.ts`: los temas y el orden de «Lo más buscado» y «Las que más resuelven»;
- `guias/<tema>.ts`: las guías, una por objeto, con bloques de párrafo, lista, tabla, pasos, pestañas, «Si algo falla», código y notas;
- `datos.ts`: los datos que se repiten en las guías (servidores de correo, DNS, horario…).

Para añadir una guía, escribe otro objeto en el fichero de su tema: la página, el buscador y el sitemap (`/academy-sitemap.xml`) se actualizan al compilar. El build falla si una guía enlaza a otra que no existe. Pruebas: `node tools/academy/interactions.mjs`. Detalles y datos pendientes en NOTAS.md, punto 38.

## Vídeo hero (home)

Debajo del buscador va el vídeo de Cloudin (`components/home/VideoHero.tsx`). Es un solo vídeo en bucle y sin audio, dividido en 4 capítulos que son tramos de tiempo; los títulos y el segundo en que empieza cada uno están en `videoHero` (`content/home.ts`). El original está en `assets/hero-cloudin.mp4`. Para la web se recodifica (720p, unos 7 MB) y se le saca el póster con `sh tools/hero-video.sh`. Pruebas: `node tools/hero-video.mjs`. Detalles en NOTAS.md, punto 35.

## Personaje asomado

`public/mascota/` contiene el personaje (Cloudy) de la sección de la raya: en la home, entre los planes y las misiones de Cloudy; en Academy, asomado a la derecha de la cabecera. Son `mascota.webp` (recorte de `assets/mascota/mascota-original.jpg` con `python3 tools/mascota/recorte.py`) y `mascota.js`, que lo anima con WebGL para que siga el ratón con la cabeza y la mirada. Parámetros en `CONFIG` y medidas de la cara y los ojos en `RIG`. Detalles en NOTAS.md, punto 36.

## Misiones de Cloudy (home)

Debajo del personaje, «¿Qué necesita tu empresa?»: tres tarjetas (Páginas web, Correo electrónico, Marketing). Al elegir una, Cloudy se zambulle detrás de la raya y la tarjeta se abre hasta mostrar su vídeo y dos planes. Componente en `components/home/Missions.tsx`; textos, colores, vídeos y planes en `content/misiones.ts` (**los planes son simulados**: hay que poner los reales).

Los vídeos originales están en `assets/mascota/cloudy-*.mp4`; para la web se recodifican (sin audio, unos 300 KB) con su portada: `sh tools/mascota/videos.sh`. Pruebas: `node tools/mascota/misiones.mjs`. Detalles en NOTAS.md, punto 39.

## Hosting para IA (home)

Debajo de las misiones, la sección «Hosting para IA» (`components/home/AiHosting.tsx`, textos en `hostingIA` de `content/home.ts`): titular, ventajas y botón a la izquierda, y el chip de gominola en 3D sobre una placa de circuito con pulsos de luz a la derecha. La placa se genera en `components/home/aiBoard.ts` con la misma cámara que el chip (`SHAPES.chip`). **Los textos son provisionales.** Pruebas: `node tools/ia/hosting-ia.mjs`. Detalles en NOTAS.md, punto 42.

### Recalibrar las piezas 3D contra las fotos

Las herramientas están en `tools/jelly/` (Python 3 con numpy y Pillow, y Playwright con Chrome). Con la web servida en `http://localhost:3000` (`sh tools/serve.sh`):

```bash
python3 tools/jelly/fit_web.py        # pose, perspectiva y proporciones de la ventana → web_fit.json
python3 tools/jelly/web_deco.py       # vista cenital de la cara superior: barras, puntos y ranura
python3 tools/jelly/cloud_shape.py    # contorno en planta de la nube → cloud_outline.txt
python3 tools/jelly/chip_cutout.py    # recorte del chip y su sombra → public/jelly/chip.webp + chip-shadow.webp
python3 tools/jelly/fit_chip.py       # chip: cámara (con el marco crema), cuerpo y patitas → chip_fit.json
python3 tools/jelly/chip_deco.py      # chip: vista cenital, marco, contorno de la estrella y capas
python3 tools/jelly/regions.py        # zonas de muestreo y color objetivo de cada material
node tools/jelly/fit-materials.mjs web && node tools/jelly/fit-materials.mjs cloud && node tools/jelly/fit-materials.mjs chip
python3 tools/jelly/bake.py           # vuelca los materiales en SHAPES (public/jelly/jelly3d.js)
node tools/jelly/shot.mjs && python3 tools/jelly/compare.py   # lado a lado con la foto + coincidencia de siluetas
node tools/jelly/interactions.mjs     # arrastre, vuelta a su sitio, móvil y Firefox en la home
node tools/jelly/shadow-check.mjs     # comprueba que la sombra no tenga líneas claras (añade «firefox» para Firefox)
```

Todo se escribe en `_inventory/jelly/` (no se versiona). La página `/jelly/test.html?shape=web|cloud|chip` muestra la pieza en el hueco exacto de la foto.

## Formularios

Los formularios mantienen sus campos, nombres, obligatorios y validación. El envío llama a `submitContact()` en `lib/submitContact.ts`, que está marcado con `TODO`. (El de «Iniciar sesión» ya es real: ver «Panel de cliente».) Ahí hay que conectar el backend que se elija; no se ha inventado ninguno. reCAPTCHA se muestra como un marcador del mismo tamaño.

## Asistente (Olabrain)

El widget de Olabrain se carga en todas las páginas públicas desde `components/layout/SiteScripts.tsx` (`next/script`, `lazyOnload`). Para cambiar de agente, cambia `OLABRAIN_AGENT`. Prueba: `node tools/olabrain.mjs`. Detalles en NOTAS.md, punto 41.

## Analítica

Se mantiene Google Analytics 4 (`G-LC74SXTVHY`) igual que en el original. Para quitarlo, borra los dos `<Script>` de `components/layout/SiteScripts.tsx`. No se carga en el panel de cliente.


## Panel de cliente (/panel/)

Panel propio que sustituye al área de cliente de WHMCS: universos Inicio · Bare Metal · Web Cloud · Dominios · Otros, como la consola de OVH con la marca de Cloudin. Análisis y mapa de funciones en `docs/panel-cliente.md`. Arquitectura en `docs/panel/architecture.md`, reparto por áreas en `docs/panel/areas.md` y decisiones en `docs/panel/decisions.md`. Detalles en NOTAS.md, puntos 43 a 46.

### Arrancar en modo simulado (sin tocar WHMCS, Plesk ni registradores)

```bash
npm install
USE_MOCK_PROVIDERS=true npm run dev                     # desarrollo
USE_MOCK_PROVIDERS=true RATE_LIMITS_RELAXED=true sh tools/serve.sh   # producción local en :3000
```

**Acceso de demostración (SOLO con el simulado):** `demo@cloudin.test` / `Cloudin-Demo-2026`. Hay otro cliente, `otro@cloudin.test` con la misma contraseña, para probar que nadie ve lo de otro. Los datos son ficticios: `server/providers/billing/mock-data.ts`. Las sesiones y la auditoría sí se guardan en la base de datos (`DATABASE_URL`), marcadas como `mock`.

Sin `USE_MOCK_PROVIDERS` el panel usa el WHMCS real **en solo lectura**. Hoy la credencial no tiene `ValidateLogin`, así que el acceso real dice que aún se está activando (permisos que faltan: `docs/panel/decisions.md`).

### Variables de entorno (también en Vercel)

| Variable | Para qué |
|---|---|
| `WHMCS_API_URL`, `WHMCS_IDENTIFIER`, `WHMCS_SECRET` | API de WHMCS |
| `WHMCS_PROXY_URL`, `WHMCS_PROXY_TOKEN` | Reenviador de IP fija. **Obligatorio en Vercel**: WHMCS solo admite IPs en lista blanca |
| `WHMCS_WRITE_ENABLED` | Escrituras en WHMCS (`true` para activarlas; por defecto apagadas) |
| `DATABASE_URL` | Supabase, pooler en modo transacción (puerto 6543) |
| `DIRECT_URL` | Supabase, sesión (5432): solo migraciones |
| `AUTH_SECRET` | 32+ caracteres aleatorios: firma cookies y cifra el 2FA |
| `APP_URL` | Origen público (`https://cloudin.pro`) para la comprobación de origen |
| `PLESK_SERVERS`, `PLESK_WRITE_ENABLED` | Servidores Plesk (JSON con id de servidor de WHMCS, host y clave) |
| `DONDOMINIO_API_USER`, `DONDOMINIO_API_PASSWORD` | DonDominio (registros nuevos) |
| `DINAHOSTING_USER`, `DINAHOSTING_PASSWORD` | dinahosting |
| `REGISTRAR_WRITE_ENABLED` | Escrituras en registradores y DNS |
| `STRIPE_SECRET_KEY`, `NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY` | Stripe de Cloudin (opcional) |
| `USE_MOCK_PROVIDERS`, `MOCK_WHMCS`, `MOCK_PLESK`, `MOCK_DONDOMINIO`, `MOCK_DINAHOSTING`, `MOCK_STRIPE` | Proveedores simulados (todos o uno a uno) |
| `MOCK_WRITES_DISABLED`, `RATE_LIMITS_RELAXED` | Solo pruebas con el simulado |

Nombres sin valores en `.env.example`. Ningún secreto llega al navegador.

### Base de datos

Supabase Postgres con Drizzle (`server/db/schema.ts`):

```bash
npm run db:generate -- --name <cambio>   # nueva migración en server/db/migrations/
npm run db:migrate                        # aplicarla (usa DIRECT_URL)
```

### Pruebas

```bash
npm run verify                                         # typecheck + lint + Vitest
BASE_URL=http://localhost:3000 npm run e2e             # Playwright, con el servidor simulado ya arrancado
E2E_START=1 npm run e2e                                # Playwright arranca él mismo el servidor simulado
npm run whmcs:check                                    # lectura real de un cliente de WHMCS (sin datos personales)
```

Las pruebas de la web (`tools/*.mjs` y `node tools/checks.mjs`) usan `http://localhost:3000` o el que indique `BASE_URL`.

### Panel: cuenta y facturación (Inicio)

Área «cuenta» (rama `feat/panel-cuenta`, NOTAS.md punto 47). Rutas:

| Ruta | Qué hace | WHMCS |
|---|---|---|
| `/panel/facturas/` | Lista con filtros por estado y año, paginada; pendiente y vencidas | `GetInvoices` |
| `/panel/facturas/<id>/` | Detalle, pagos y **pagar**: saldo, tarjeta guardada, tarjeta nueva (Stripe), transferencia y, como último recurso, el área de WHMCS | `GetInvoice`, `ApplyCredit`, `CapturePayment`, `AddInvoicePayment`, `CreateSsoToken` |
| `/panel/facturas/<id>/pdf/` | PDF original por SSO o copia imprimible | `CreateSsoToken` / `GetInvoice` |
| `/panel/pedidos/` y `/<id>/` | Pedidos y su detalle | `GetOrders` |
| `/panel/saldo/` | Saldo a favor, abonos, pagos y devoluciones | `GetClientsDetails`, `GetCredits`, `GetTransactions` |
| `/panel/formas-de-pago/` | Tarjetas (Stripe Elements) y cuentas SEPA: añadir, predeterminada, eliminar | `GetPayMethods`, `AddPayMethod`, `UpdatePayMethod`, `DeletePayMethod` |
| `/panel/cuenta/` | Datos de facturación con validación de NIF y VIES | `GetClientsDetails`, `UpdateClient` |
| `/panel/cuenta/contactos/` | Contactos: crear, editar, borrar | `GetContacts`, `AddContact`, `UpdateContact`, `DeleteContact` |
| `/panel/cuenta/seguridad/` | Contraseña (email de WHMCS), 2FA y sesiones | `ResetPassword` |

- **Código:**
  - servidor en `server/cuenta/`: reglas, servicios, Server Actions en `actions/`, VIES, IBAN y copia imprimible;
  - componentes en `components/panel/cuenta/`;
  - Stripe real en `server/providers/payment/stripe-http.ts`.
- **Hoy con el WHMCS real** funcionan, en lectura: facturas, detalle, copia imprimible y datos de facturación. El resto dice «todavía no disponible» hasta que la credencial tenga los permisos (`docs/panel/decisions.md`).
- **Tarjetas:** solo con `STRIPE_SECRET_KEY` y `NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY` de Cloudin. En la demo, una tarjeta de prueba simulada (no se carga Stripe).
- **Transferencia:** `CLOUDIN_BANK_TRANSFER_HOLDER`, `CLOUDIN_BANK_TRANSFER_IBAN` (y opcionales `…_BANK`, `…_BIC`).

```bash
npx vitest run server/cuenta                        # reglas, servicios (propiedad), Stripe, VIES, IBAN
BASE_URL=http://localhost:3000 npx playwright test tests/e2e/cuenta.spec.ts   # con el servidor simulado RECIÉN arrancado
npx tsx tools/panel/cuenta-check.ts                 # lectura real de WHMCS para el área (sin datos personales)
```


### Soporte (tickets) · `/panel/soporte/`

Lista con filtros (`?estado=abiertos|respondidos|cerrados`), conversación, abrir, responder con adjuntos y cerrar, sobre WHMCS (`GetTickets`, `GetTicket`, `GetSupportDepartments`, `OpenTicket`, `AddTicketReply`, `UpdateTicket`, `GetTicketAttachment`). Detalles en NOTAS.md, punto 48.

- **Enlace para las demás áreas:** `ticketLink({ serviceId, domainId, subject, department })` de `components/panel/soporte/ticket-link.ts` (o `openTicketHref` del kit, que es lo mismo) → `/panel/soporte/nuevo/?servicio=…&dominio=…&asunto=…&departamento=tecnico|facturacion|comercial`. El servicio y el dominio pasan por el guarda antes de preseleccionarse.
- **Adjuntos:** hasta 3 archivos JPG, PNG, GIF, PDF, TXT, LOG o ZIP, de 2 MB cada uno y 3 MB en total. Deben estar también en «Allowed File Attachment Types» de WHMCS.
- **`SUPPORT_DEPARTMENT_IDS`** (opcional): departamentos que se ofrecen al abrir un ticket.
- **Hoy, con el WHMCS real:** la credencial no tiene permisos de tickets, así que la lista y la ficha dicen que aún no se pueden ver desde aquí y enlazan al área de clientes de WHMCS y al teléfono. Con `WHMCS_WRITE_ENABLED=false`, abrir, responder y cerrar tampoco se ofrecen.
- **Pruebas:** `npx vitest run server/soporte` y `BASE_URL=… npx playwright test tests/e2e/soporte.spec.ts`. La prueba de escrituras apagadas necesita un servidor con `MOCK_WRITES_DISABLED=true` y `E2E_WRITES_DISABLED=true` al lanzar Playwright.

### Web Cloud: alojamientos y correo (Plesk)

Área `webcloud` (rama `feat/panel-webcloud`). Detalles en NOTAS.md (punto 49) y decisiones en `docs/panel/decisions.md`.

- **Rutas:** `/panel/web-cloud/alojamientos/` (lista) y la ficha `/panel/web-cloud/alojamientos/<id>/` con pestañas Resumen · Correo · FTP · Bases de datos · Dominios · Apps · Copias · Servidor · Seguridad · Consumo; `/panel/web-cloud/correo/` (planes de solo correo y correo de cada alojamiento) y `/panel/web-cloud/correo/<id>/`. Un buzón: `…/correo/buzon/?direccion=info%40dominio.es`.
- **Código:** cliente real de Plesk en `server/providers/hosting/plesk-*.ts` (REST `/api/v2`, XML `agent.php`, CLI por REST con lista blanca); DNS de Plesk para el área de Dominios en `plesk-dns.ts`; acciones y reglas en `server/webcloud/`; formularios en `components/panel/webcloud/`.
- **Configuración:** `PLESK_SERVERS='[{"id":<serverid de WHMCS>,"host":"sN.cloudinhosting.com","apiKey":"…","port":8443,"hostnames":["otro nombre en WHMCS"]}]'` y `PLESK_WRITE_ENABLED=true` para escribir. Sin `PLESK_SERVERS` cada sección dice «todavía no disponible» con un ticket. La contraseña del alojamiento usa `ModuleChangePw` de WHMCS (`WHMCS_WRITE_ENABLED`).
- **Probar:** `npx vitest run server/providers/hosting server/webcloud` y, con el servidor simulado arrancado, `BASE_URL=… npx playwright test tests/e2e/webcloud.spec.ts`.

### Dominios (`/panel/dominios/`)

- **Lista, ficha y pestañas:** resumen y renovación, servidores DNS y glue, zona DNS (con plantillas de Google Workspace y Microsoft 365 y restaurar), DNSSEC, redirecciones y parking, contactos y seguridad (bloqueo, código de transferencia, privacidad). Registrar y transferir llevan a `/comprar/?dominio=…&tipo=registro|transferencia`.
- **Código:** rutas en `app/panel/dominios/`, una sola Server Action (`app/panel/dominios/actions.ts` → `server/dominios/mutations.ts`), cargas en `server/dominios/load.ts`, disponibilidad y precios en `server/dominios/availability.ts` (la usa también la compra), componentes en `components/panel/dominios/`.
- **Proveedores reales:** `server/providers/registrar/dondominio.ts` y `dinahosting.ts` (con su transporte `*-api.ts`), `server/providers/dns/{plesk,dondominio,dinahosting,public}-dns.ts`. Se activan con credenciales y `REGISTRAR_API_LIVE=true`; las escrituras siguen detrás de `REGISTRAR_WRITE_ENABLED` / `PLESK_WRITE_ENABLED`. Desde Vercel necesitan un reenviador de IP fija propio (`REGISTRAR_PROXY_URL`, `REGISTRAR_PROXY_TOKEN`). El DNS público (zonas externas y servidores DNS reales) funciona sin credenciales.
- **Pruebas:** `npx vitest run server/dominios server/providers` y `BASE_URL=… npx playwright test tests/e2e/dominios.spec.ts`.


### Bare Metal y Otros (área «baremetal»)

VPS, servidores dedicados, licencias e IP (`/panel/bare-metal/…`) y servicios de agencia y productos sin módulo (`/panel/otros/`). Detalles en NOTAS.md (punto 51).

- **Listas** con estado, IP, vencimiento e importe; lo cancelado o terminado va plegado aparte.
- **Ficha** (`…/<id>/`) con pestañas: Resumen (datos, características, complementos y facturas del servicio), Gestión (solo VPS y dedicados), Cambiar de plan y Cancelar.
- **Gestión de la máquina** con `InfraProvider` (`server/providers/infra/`), elegido con `INFRA_PROVIDER`:
  - `none` (por defecto en producción): no hay API del proveedor de los VPS y dedicados, así que cada gestión es un «Abrir ticket» con el servidor ya elegido;
  - `mock` (con `USE_MOCK_PROVIDERS=true`): encender, apagar, reiniciar, consola, reinstalar y snapshots en memoria (máquinas 5202 y 5203 de la demo).
- **Cambio de plan** con `UpgradeProduct` (`calconly` para el precio y pedido con confirmación) y **cancelación** con `AddCancelRequest` (confirmar identidad, motivo y casilla). Las dos detrás de `WHMCS_WRITE_ENABLED`.

```bash
BASE_URL=http://localhost:3000 npx playwright test tests/e2e/baremetal.spec.ts   # con el servidor simulado
npx tsx tools/panel/baremetal-check.ts                                           # lectura real de WHMCS: recuentos, sin datos personales
```

## Compra (/comprar/)

Proceso de compra de la web, enlazado con el panel: producto → configuración → cuenta → revisión y pago → confirmación. Sustituye al carrito de WHMCS cuando las escrituras en WHMCS están activas; mientras tanto los botones de la web siguen yendo al carrito de WHMCS. Detalles en NOTAS.md, punto «Compra en la web» (47), y decisiones en `docs/panel/decisions.md`.

| Dónde | Qué |
|---|---|
| `app/(site)/comprar/` | Pantallas (dinámicas), `actions.ts` (Server Actions) y `buscar/route.ts` (buscadores de dominio) |
| `server/compra/` | Reglas del carrito, IVA, dominios, pedido y pago (`*-core.ts`, probadas con Vitest) y su cableado (carrito en Postgres, cookie `cld_cart`) |
| `components/compra/` | Marco con los pasos, resumen del pedido, formularios y pago con tarjeta |
| `lib/orderLinks.ts` | A dónde van «Contratar» y los buscadores de dominio de la web (compra nueva o carrito de WHMCS) |

```bash
USE_MOCK_PROVIDERS=true npm run dev        # http://localhost:3000/comprar/?pid=2  (demo: demo@cloudin.test)
BASE_URL=http://localhost:3000 npx playwright test tests/e2e/compra.spec.ts
```

### Integración del panel (todas las áreas)

Las seis áreas están en `feat/panel` (NOTAS.md, punto 53). Enlaces entre ellas:

- **Tickets:** `ticketLink({ serviceId, domainId, subject, department })` en todas las áreas.
- **DNS:** `dnsFor(domain)` decide el proveedor por los servidores DNS; la zona en Plesk la sirve un solo cliente (`hosting/plesk-dns.ts`).
- **Compra:** Dominios › Registrar/Transferir y los botones de la web llevan a `/comprar/`; `/comprar/?dominio=X&tipo=…` abre la búsqueda con el dominio puesto.
- **Resumen:** números y accesos de cada universo; la cabecera de la web muestra el menú de la cuenta con sesión.

```bash
USE_MOCK_PROVIDERS=true RATE_LIMITS_RELAXED=true sh tools/serve.sh       # servidor simulado RECIÉN arrancado
BASE_URL=http://localhost:3000 npx playwright test                       # todas las áreas + integración
BASE_URL=http://localhost:3000 npx playwright test tests/e2e/integracion.spec.ts   # recorrido a 1440 y 390 px
```

**Variables de entorno en Vercel** (nombres; valores solo en `.env.local` y en Vercel): `WHMCS_API_URL`, `WHMCS_IDENTIFIER`, `WHMCS_SECRET`, `WHMCS_PROXY_URL`, `WHMCS_PROXY_TOKEN`, `WHMCS_WRITE_ENABLED`, `WHMCS_CLIENT_AREA_URL` (opcional), `DATABASE_URL`, `AUTH_SECRET`, `APP_URL`; cuando existan: `PLESK_SERVERS`, `PLESK_WRITE_ENABLED`, `DONDOMINIO_API_USER`, `DONDOMINIO_API_PASSWORD`, `DINAHOSTING_USER`, `DINAHOSTING_PASSWORD`, `REGISTRAR_API_LIVE`, `REGISTRAR_WRITE_ENABLED`, `REGISTRAR_PROXY_URL`, `REGISTRAR_PROXY_TOKEN`, `STRIPE_SECRET_KEY`, `NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY`, `CLOUDIN_BANK_TRANSFER_HOLDER`, `CLOUDIN_BANK_TRANSFER_IBAN` (y `…_BANK`, `…_BIC`), `SUPPORT_DEPARTMENT_IDS`, `INFRA_PROVIDER`, `INFRA_WRITE_ENABLED`. `DIRECT_URL` y `SUPABASE_PROJECT_REF` solo hacen falta para migrar. Nunca en producción: `USE_MOCK_PROVIDERS`, `MOCK_*`, `RATE_LIMITS_RELAXED`, `WHMCS_DIRECT`.

### Revisión de seguridad del panel (2026-12-19)

NOTAS.md, punto 54; decisiones en `docs/panel/decisions.md`. Reglas que hay que mantener:

- **Dominios:** solo un dominio activo (o en gracia o redención) llega al registrador o a la zona DNS (`isManageableDomainStatus` en `registrarFor` y `dnsFor`). Uno pendiente, caducado, cancelado o transferido se ve en solo lectura.
- **Acceso:** solo entra el titular de la cuenta de WHMCS; con el 2FA de WHMCS activo hace falta el 2FA del panel; un código TOTP vale una vez; límite de intentos por IP, por IP + correo y por correo.
- **Plesk:** el usuario del sistema de la suscripción tiene que coincidir con el del servicio de WHMCS (sin usuario no se gestiona).
- **Web Cloud:** confirmar la identidad también para cambiar contraseñas de buzón, FTP o base de datos, crear usuarios FTP o de base de datos y desviar el correo.
- **Pruebas:** `server/security/cross-tenant.test.ts` (el cliente A contra lo del cliente B en cada área), `server/auth/flows.test.ts` y `server/auth/totp.test.ts`.

### Revisión de UX del panel (2026-12-19)

NOTAS.md, punto 55. Capturas de revisión con el servidor simulado en marcha (`USE_MOCK_PROVIDERS=true RATE_LIMITS_RELAXED=true`, por ejemplo con `PORT=3210`):

- `npx tsx tools/panel/screens.mjs [auth|compra|panel]`: todas las pantallas a 1440 y 390 px en `_screens/<área>-<ancho>/` (fuera de git); `npx tsx tools/panel/audit.mjs` recorre el panel buscando scroll horizontal, campos sin etiqueta, enlaces vacíos y textos rotos, y mide el foco. `BASE_URL` (por defecto `http://localhost:3210`).
- Reglas de las tablas del panel: `DataTable` admite `nowrap` por columna (fechas, números); las columnas `align: 'right'` ya no se parten. La columna `primary` es el título de la ficha en móvil: ponla primero.
- Estados de página completa (`EmptyState`/`ErrorState` con `heading`) llevan el h1.
