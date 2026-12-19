# Panel de cliente de Cloudin: análisis y prompt de desarrollo

Fecha: 2026-12-19. Para quien vaya a construir el panel: personas o agentes.

## 1. Qué se quiere

El área de cliente de WHMCS (`panel.cloudin.pro`) se sustituye por un panel propio, sencillo y profesional:

- **Referencias:** con el lenguaje visual de cloudin.pro, pero más integrado, como la consola de OVH. La base es el área de cliente que ya existe para OLA (`oladc.com/app`).
- **Menú principal:**
  - **Inicio:** resumen, facturas, pedidos, saldo, formas de pago, cuenta y soporte.
  - **Bare Metal:** VPS, servidores dedicados, licencias e IP.
  - **Web Cloud:** alojamientos y correo.
  - **Dominios.**
  - **Otros:** servicios de agencia y productos sin módulo.
- **Fuente de datos:** WHMCS es el libro de registro. Para lo que WHMCS no gestiona, el panel habla directamente con Plesk y con el registrador:
  - el interior de los alojamientos;
  - la zona DNS y las redirecciones de los dominios.
- **Todo dentro del panel,** sin mandar al cliente a WHMCS ni a Plesk, salvo donde no haya API (ver § 4).
  - Datos de facturación y forma de pago.
  - Tickets de soporte.
  - Dominios como en dinahosting o Hostinger: DNS, zona, contactos, bloqueo, código de transferencia, DNSSEC, redirecciones, parking y renovación.
  - Alojamientos: correo, FTP, bases de datos, dominios, apps instalables, backups, servidor y seguridad.

## 2. Lo que hay hoy (comprobado el 2026-12-19)

### 2.1 WHMCS de Cloudin

Comprobado con llamadas de solo lectura; sin datos personales.

- **Volumen:** 254 clientes, 1.101 servicios (731 activos), 284 dominios (253 activos) y 161 productos.
- **Alojamiento: Plesk.** 157 servicios activos usan el módulo `plesk`, en 6 servidores.
- **VPS KVM, dedicados, add-ons de Bare Metal, licencias Plesk y unos 120 servicios de agencia no tienen módulo** (son manuales). Para gestionar VPS o dedicados hará falta la API del proveedor de infraestructura.
- **Dominios:** 242 de los 253 activos no tienen registrador asignado; 11 usan dinahosting. Mientras no se asigne, las acciones `Domain*` de WHMCS fallan con «Registrar Function Not Supported».
- **Pasarelas de pago:** stripe (la principal), banktransfer y directdebit.
- **La credencial de API solo puede leer** productos, clientes, servicios, dominios, facturas y precios de TLD. Tickets, formas de pago, login, SSO y cualquier escritura están denegados (§ 6.2).
- **Seguridad:** `GetClientsProducts` devuelve la contraseña de cada servicio en claro. El backend la elimina siempre antes de enviar nada al navegador.

### 2.2 Área de cliente de OLA (`~/_Dev/oladc.com`)

**Qué se aprovecha:**
- Next.js 16 con Postgres (Supabase + Drizzle).
- Autenticación propia: argon2, sesiones en base de datos, 2FA TOTP y verificación de email.
- Adaptador `packages/whmcs` con validación zod, reintentos solo en lecturas, interruptor `WHMCS_WRITE_ENABLED`, cliente simulado y reenviador de IP fija `proxy.oladc.com`.
- Menú de «universos» como datos (`nav-model.ts`).
- Facturas con PDF vía SSO, saldo, formas de pago con Stripe y fichas de detalle.
- Vitest, Playwright y CI.

**Qué falta:**
- Casi todo es solo lectura contra WHMCS:
  - los datos de facturación no se envían a WHMCS;
  - las formas de pago solo están en Stripe;
  - no hay tickets.
- Dominios y alojamientos solo se listan; sus acciones son botones de «Pronto».
- No hay adaptador de Plesk ni de registrador.
- No es multimarca: no hay columna `brand` ni tema por dominio. Cambiar la marca es un trabajo moderado (variables CSS, tipografías, logo y unos 18 textos «OLA»).

## 3. Arquitectura propuesta

### 3.1 Dónde vive

cloudin.pro es una web estática (`output: 'export'`). No puede alojar un panel con login ni guardar claves, así que el panel va en una app con servidor.

**Propuesta: un solo panel multimarca** (opción C del prompt `cloudin-net-migracion.md` de oladc):
- La misma app sirve `panel.oladc.com` y el panel de Cloudin, con el tema elegido por dominio.
- Los dos usan el mismo WHMCS.
- Una sola base de código, que evoluciona a la vez para las dos marcas.

### 3.2 Proveedores detrás de interfaces

Nada llama a una API fuera de su adaptador.

| Interfaz | Implementación | Para qué |
|---|---|---|
| `Billing` (WHMCS) | `packages/whmcs`, ampliado | Clientes, contactos, facturas, pedidos, formas de pago, tickets, servicios, dominios en WHMCS, SSO |
| `HostingProvider` | Plesk: REST `/api/v2`, CLI sobre REST y XML `agent.php` | Correo, FTP, bases de datos, dominios y alias, DNS, SSL, PHP, WordPress Toolkit, backups, protección, consumo |
| `RegistrarProvider` | dinahosting (`Domain_*`), por defecto | Contactos, servidores DNS, bloqueo, authcode, privacidad, DNSSEC (DS), renovación automática |
| `DnsProvider` | DNS de Plesk (`ns*.cloudinhosting.com`) o dinahosting, según decisión | Registros de zona, redirecciones web, redirecciones de correo, parking |
| `InfraProvider` | Pendiente: proveedor de los VPS y dedicados sin módulo | Encender, reiniciar, consola, reinstalar, IP, snapshots |

**Cómo se elige el proveedor:** el de cada servicio sale de WHMCS (`servertype`/`serverid` del producto y `registrar` del dominio). Cada servidor Plesk tiene su propia clave de API.

### 3.3 Seguridad (obligatoria)

- **Claves solo en el servidor:** WHMCS, una de admin por servidor Plesk y la del registrador.
- **Propiedad comprobada en cada petición:** sesión → `clientid` → el servicio o dominio pertenece a ese cliente y está activo → suscripción de Plesk correspondiente. Toda llamada se limita a esos IDs. La credencial de WHMCS es de admin y no limita nada por sí misma.
- **Entradas validadas con zod.**
- **Utilidades de Plesk CLI:**
  - Solo las de una lista blanca.
  - Parámetros siempre como array: nada de construir líneas de comando.
- **Acciones sensibles** (authcode, contactos, desbloqueo, servidores DNS, borrar buzones o bases de datos):
  - se vuelve a pedir la contraseña o el 2FA;
  - se confirma antes de hacerlas;
  - quedan en un registro de auditoría: quién, qué, servicio, antes y después, e IP.
- **Límites de uso** por usuario y por proveedor, y protección CSRF.
- **Acceso a Plesk sin contraseña:**
  - con la cuenta del cliente, nunca con la de admin;
  - sesión de un solo uso;
  - URL de vuelta en lista blanca.

## 4. Mapa de funciones

**Leyenda:**
- ✅ ya en OLA, a adaptar
- 🟢 WHMCS, con permisos nuevos
- 🔵 API de Plesk
- 🟣 API del registrador o de DNS
- 🟠 acceso a Plesk sin contraseña (no hay API)
- ⛔ bloqueado hasta resolver algo

### Inicio y cuenta

**Resumen:** facturas y saldo ✅; estado de pago de los servicios ✅.

**Facturas:**
- lista ✅ y PDF ✅;
- pagar desde el panel: Stripe o SSO a `viewinvoice` 🟢.

**Pedidos:** `GetOrders` 🟢.

**Formas de pago:**
- tarjetas con Stripe Elements y su token guardado en WHMCS con `AddPayMethod` 🟢;
- cuenta bancaria y domiciliación 🟢;
- nunca se envían números de tarjeta en claro.

**Datos de facturación y contactos:** `UpdateClient` y `Add/UpdateContact` 🟢, con validación VIES ✅.

**Soporte (tickets):**
- lista, detalle, abrir ticket con servicio o dominio asociado, responder, adjuntos y cerrar;
- departamentos;
- acciones `GetTickets`, `GetTicket`, `OpenTicket`, `AddTicketReply`, `GetTicketAttachment`, `UpdateTicket` y `GetSupportDepartments` 🟢.

### Bare Metal

**Lista y ficha de VPS, dedicados, licencias e IP** ✅. Se leen de WHMCS, clasificando por grupo de producto, no solo por id.

**VPS con Plesk** (CVPS 1 y 2, VPS L y M): acceso a Plesk sin contraseña 🟠.

**VPS y dedicados sin módulo:**
- solo lectura, y «Abrir ticket» para cualquier gestión;
- la gestión real ⛔ hasta saber el proveedor y tener su API.

**Cambio de plan:** `UpgradeProduct` con `calconly` para mostrar el precio 🟢.

**Cancelación:** `AddCancelRequest` 🟢.

### Web Cloud (alojamientos)

| Sección | Qué hace | Fuente |
|---|---|---|
| Resumen | Plan, servidor, versiones de PHP y de la base de datos, SSL, consumo de disco y tráfico, renovación | WHMCS + 🔵 `webspace get` |
| Correo | Buzones (crear, cuota, contraseña, borrar), alias, redirecciones, autorrespuesta, antispam; enlace al webmail | 🔵 XML `mail`, `spamfilter` |
| FTP | Cuentas, contraseña, carpeta | 🔵 REST `/ftpusers` |
| Bases de datos | Crear y borrar, usuarios; phpMyAdmin | 🔵 REST `/databases`, `/dbusers` y 🟠 |
| Dominios | Subdominios y alias del alojamiento | 🔵 XML `subdomain`, `site-alias` |
| Apps | WordPress: instalar, listar, actualizar; tienda de apps | 🔵 CLI `wp-toolkit` |
| Backups | Listar, crear y restaurar | 🔵 `pleskbackup`/`pleskrestore`. Verificar en el servidor: es lo más débil |
| Servidor | Versión y ajustes de PHP, forzar HTTPS; tareas programadas | 🔵 y 🟠 (las tareas programadas no tienen API) |
| Seguridad | SSL con Let's Encrypt, directorios protegidos, ModSecurity o Imunify si está instalado | 🔵 `extension letsencrypt`, XML `protected-dir` |
| Ficheros y SSH | Explorador de ficheros, terminal | 🟠 |
| Consumo | Disco, tráfico, estadísticas | 🔵 y 🟠 AWStats |
| Contraseña del alojamiento | Cambiar la contraseña | 🟢 `ModuleChangePw` |

### Dominios

**Lista, ficha y renovación automática:** ✅ y 🟢 `UpdateClientDomain`.

**Renovar:** `DomainRenew` con su factura 🟢.

**Servidores DNS, bloqueo, código de transferencia, contactos y privacidad:**
- con `Domain*` de WHMCS 🟢, o con la API de dinahosting 🟣;
- ⛔ en los 242 dominios sin registrador hasta asignarlo.

**Zona DNS:** A, AAAA, CNAME, MX, TXT, SRV y CAA, con plantillas (Google, Microsoft 365) y restaurar la zona por defecto 🟣.

**DNSSEC:** DS en el registrador 🟣.

**Redirecciones web y de correo, y parking** 🟣.

**Comprobar disponibilidad y registrar dominios nuevos:**
- `DomainWhois` y `GetTLDPricing` 🟢;
- `AddOrder` 🟢.

### Otros

**Servicios de agencia y productos sin módulo** (SEO, Ads, redes sociales, diseño web, Kit Digital):
- se muestran con su estado, vencimiento e importe;
- desde aquí se abre un ticket.

## 5. Plan por fases

Cada fase se publica y se prueba antes de pasar a la siguiente.

1. **Base multimarca:**
   - tema Cloudin (Oswald, Poppins, marino `#01213a`, cian `#00fcef`, azul `#0044eb`, logo) elegido por dominio;
   - columna `brand`;
   - menú de cinco universos;
   - clasificación de productos por grupo de WHMCS;
   - quitar la contraseña de los servicios en el adaptador;
   - login, importación de clientes y paso de WHMCS a la nueva área.
2. **Cuenta y facturación:** datos y contactos sincronizados con WHMCS, formas de pago, pago de facturas y pedidos.
3. **Soporte:** tickets completos.
4. **Alojamientos:**
   - adaptador de Plesk con varios servidores y la correspondencia suscripción ↔ servicio;
   - en este orden: correo, FTP, bases de datos, dominios y alias, SSL y HTTPS, PHP, apps, backups, acceso a Plesk y consumo.
5. **Dominios:** adaptador del registrador y de DNS; zona, servidores DNS, contactos, bloqueo, authcode, DNSSEC, redirecciones, parking y renovación.
6. **Bare Metal y Otros:** fichas, cambio de plan, cancelación y tickets; gestión de VPS cuando haya proveedor y API.
7. **Cierre:**
   - auditoría, límites de uso y pruebas de propiedad de servicios (que un cliente no pueda tocar lo de otro);
   - accesibilidad;
   - móvil a 390 px;
   - Playwright con proveedores simulados.

## 6. Qué hace falta antes de construir

### 6.1 Decisiones

1. **Dónde vive:** panel multimarca en la app de oladc (recomendado), monorepo o repositorio aparte.
2. **Dirección del panel.** WHMCS sigue en `panel.cloudin.pro`, así que el panel necesita otra, por ejemplo `clientes.cloudin.pro`.
3. **Cuentas:**
   - ¿un cliente de Cloudin y uno de OLA con el mismo email son la misma cuenta?
   - ¿los 246 clientes se importan de golpe o al entrar por primera vez?
4. **Registrador de los 242 dominios sin registrador en WHMCS,** y si se asigna en WHMCS.
5. **Dónde están las zonas DNS:** Plesk en `ns*.cloudinhosting.com` o dinahosting.
6. **Proveedor de los VPS y dedicados sin módulo,** y si tiene API.
7. **¿El cliente puede entrar en Plesk** (acceso sin contraseña) o todo se hace en el panel?

### 6.2 Accesos

Las claves van solo en `.env.local` y en Vercel, nunca en el chat.

**Permisos nuevos en WHMCS** para un rol de API propio del panel, en *Setup › Staff › Manage API Credentials › API Roles*, con la IP del panel en la lista blanca:

- **Acceso:** `ValidateLogin`, `CreateSsoToken`.
- **Cliente:** `UpdateClient`, `GetContacts`, `AddContact`, `UpdateContact`, `DeleteContact`, `GetUsers`, `GetEmails`.
- **Facturación:**
  - formas de pago: `GetPayMethods`, `AddPayMethod`, `UpdatePayMethod`, `DeletePayMethod`, `GetPaymentMethods`;
  - movimientos, saldo y presupuestos: `GetTransactions`, `GetCredits`, `ApplyCredit`, `GetQuotes`, `AcceptQuote`;
  - divisas: `GetCurrencies`.
- **Pedidos:** `GetOrders`, `AddOrder`, `GetPromotions`.
- **Tickets:** `GetTickets`, `GetTicket`, `GetTicketCounts`, `GetSupportDepartments`, `GetSupportStatuses`, `OpenTicket`, `AddTicketReply`, `GetTicketAttachment`, `UpdateTicket`.
- **Servicios:** `GetClientsAddons`, `UpgradeProduct`, `ModuleChangePw`, `ModuleChangePackage`, `ModuleCustom`, `AddCancelRequest`.
- **Dominios:** `DomainUpdateNameservers`, `DomainUpdateLockingStatus`, `DomainRequestEPP`, `DomainUpdateWhoisInfo`, `DomainToggleIdProtect`, `DomainRenew`, `DomainWhois`, `UpdateClientDomain`, `GetRegistrars`.
- **Opcionales:** `WhmcsDetails`, `GetServers`.

**Plesk**, para cada uno de los 6 servidores:
- clave de API de admin;
- API remota activada;
- IP del panel permitida;
- extensiones instaladas: WP Toolkit, Let's Encrypt, Imunify, SSH Terminal, DNSSEC;
- sistema de backups;
- para el acceso sin MFA, `[ext-mfa] allowSkipRSession=true` en `panel.ini`.

**dinahosting:** usuario de API (hay que pedirlo) y su restricción de IP.

## 7. Prompt de desarrollo

> Eres el ingeniero responsable del **panel de cliente de Cloudin**. Constrúyelo sobre el área de cliente de OLA (`~/_Dev/oladc.com`, `/app`), como panel multimarca, salvo que `docs/panel-cliente.md` § 6.1 diga otra cosa. Lee antes:
> - `AGENTS.md`, `docs/architecture.md`, `docs/decisions.md`, `docs/whmcs-setup.md` y los prompts de las fases 5 y 6 de oladc;
> - este documento entero;
> - la guía de Next.js de `node_modules/next/dist/docs/`.
>
> **Objetivo.** Un panel sencillo, funcional y profesional, al estilo de la consola de OVH con la marca de Cloudin:
> - menú Inicio · Bare Metal · Web Cloud · Dominios · Otros;
> - WHMCS como fuente de datos;
> - Plesk y el registrador para lo que WHMCS no gestiona;
> - todo lo del § 4, por las fases del § 5.
>
> **Reglas.**
> - **Proveedores solo detrás de sus adaptadores** (`Billing`, `HostingProvider`, `RegistrarProvider`, `DnsProvider`, `InfraProvider`), con un simulado para cada uno. Las pruebas y los entornos de desarrollo usan los simulados.
> - **Acciones de API nuevas:**
>   - cada una se comprueba en la documentación oficial y con una llamada real de solo lectura;
>   - se anota con fecha en `docs/decisions.md`.
>   - **Nunca se escribe en el WHMCS, el Plesk ni el registrador de producción sin aprobación expresa,** acción por acción la primera vez. Las escrituras van detrás de interruptores (`WHMCS_WRITE_ENABLED`, `PLESK_WRITE_ENABLED`, `REGISTRAR_WRITE_ENABLED`), apagados por defecto.
> - **Seguridad, la del § 3.3.** Hay que probar que un cliente no puede leer ni cambiar un servicio, dominio, buzón o ticket de otro: es una prueba obligatoria en cada sección. Nunca se envía al navegador una contraseña de servicio, una clave ni un token.
> - **Sin datos inventados.** Lo que no tenga API se muestra como acceso a Plesk, como enlace o como «Abrir ticket», nunca como un botón falso. Lo bloqueado del § 4 (⛔) se muestra en solo lectura, explicando por qué.
> - **Diseño:**
>   - tokens del tema Cloudin;
>   - componentes compartidos con OLA;
>   - cada pantalla con estados de carga, vacío y error;
>   - escritorio y móvil a 390 px sin desbordar;
>   - accesible (teclado, foco, contraste).
> - **Calidad:**
>   - TypeScript estricto, sin `any`;
>   - Vitest para adaptadores y reglas;
>   - Playwright por sección con proveedores simulados;
>   - `npm run verify` en verde antes de cada PR.
> - **Trabajo:**
>   - una rama y un PR por fase, con capturas;
>   - commits convencionales;
>   - las decisiones no obvias, en `docs/decisions.md`.
> - **Pregunta antes de:** cambios de DNS, escrituras en producción, emails a clientes, importaciones masivas, borrados y migraciones con pérdida de datos.
>
> **Al terminar cada fase,** informa de:
> - qué funciona contra los proveedores reales y qué solo con los simulados;
> - qué permisos o credenciales faltan;
> - qué queda bloqueado.
