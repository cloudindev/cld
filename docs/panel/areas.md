# Panel de cliente: áreas y propiedad de ficheros

Fecha: 2026-12-19. Seis agentes trabajan en paralelo sobre `feat/panel`, cada uno en su rama y su worktree. Para que no haya conflictos:

- **Cada área solo crea o cambia ficheros de su lista.**
- **Los ficheros compartidos solo se amplían**: se añade al final o en el bloque de esa área, sin cambiar ni borrar lo de otros.
- La base (`server/` común, cáscara, kit, auth) es del área «base». Si hace falta cambiarla, se pide en el PR y no se toca.

## Reglas para todas las áreas

1. **Contexto y guardas.** Toda página, Server Action o Route Handler:
   - empieza por `requirePanelContext()` o `requireActionContext()`;
   - después, el guarda de propiedad que toque (`server/guards/ownership.ts`), con el id sin validar.
   - Nunca se usa un `clientId` que no venga del contexto.
2. **Proveedores solo por el registro** (`server/providers/index.ts`): `billing()`, `hosting()`, `registrarFor()`, `dnsFor()`, `newDomainRegistrar()`, `payments()`. Nadie importa un `http.ts` ni hace `fetch` a un proveedor fuera de `server/providers/`.
3. **Entradas validadas con zod.** Los mensajes de error van en español.
4. **Acciones sensibles:**
   - `isRecentlyAuthenticated` o `needsReauth` (`/panel/confirmar/?next=`);
   - `enforceRateLimit('sensitive', …)`;
   - `audit(...)`.
5. **Escrituras.** Si el proveedor lanza `writes_disabled` o `not_configured`, se muestra `<WritesDisabledNotice />` o el `customerMessage`. Nunca un fallo mudo.
6. **Lo que no tiene API** (ficheros, SSH, cron, phpMyAdmin, registrador desconocido, gestión de VPS sin proveedor): `<OpenTicketButton serviceId|domainId subject />`. Nunca un botón falso.
7. **Interfaz:**
   - el kit de `components/panel/ui` y `forms.module.css`;
   - estados de carga, vacío y error;
   - sin scroll horizontal a 390 px;
   - accesible;
   - textos en español e identificadores en inglés.
8. **Pruebas:**
   - Vitest para las reglas del área: `server/<área>/**/*.test.ts`;
   - Playwright en `tests/e2e/<área>.spec.ts` con el simulado, incluida la prueba de que un cliente no ve lo de otro (cliente 9002 de la demo).
9. **Documentación:**
   - un punto nuevo en `NOTAS.md`: se numera al hacer el merge, el siguiente libre;
   - decisiones con fecha en `docs/panel/decisions.md`: solo se añaden al final.
10. **Enlaces a la web pública** (`/hosting/`, `/academy/`…) con `<a>`, no con `Link`, para que el panel no herede los scripts de la web.

## Áreas

### `cuenta` · Inicio: facturas, pedidos, saldo, formas de pago, mi cuenta

- **Rutas:** `app/panel/(inicio)/facturas/**`, `pedidos/**`, `saldo/**`, `formas-de-pago/**`, `cuenta/**` (incluidos datos, contactos, seguridad y 2FA, y sesiones).
- **Código de servidor:** `server/cuenta/**`.
- **Componentes:** `components/panel/cuenta/**`.
- **Pruebas:** `tests/e2e/cuenta.spec.ts`.
- **Puede usar:**
  - `server/auth/totp.ts`: `beginTotpEnrolment`, `confirmTotpEnrolment`, `disableTotp`, `generateRecoveryCodes`;
  - `revokeOtherSessions` de `server/auth/session.ts`;
  - `payments()` para Stripe.
- **No toca:** `app/panel/(inicio)/page.tsx` (Resumen, de «base»).

### `soporte` · Tickets

- **Rutas:** `app/panel/soporte/**`.
- **Código y componentes:** `server/soporte/**`, `components/panel/soporte/**`.
- **Pruebas:** `tests/e2e/soporte.spec.ts`.
- `/panel/soporte/nuevo/` acepta `?servicio=`, `?dominio=`, `?asunto=` y `?departamento=tecnico|facturacion|comercial`. Lo genera `openTicketHref()`. El servicio y el dominio se validan con el guarda antes de asociarlos.
- Adjuntos: tamaño y tipo limitados en el servidor; descarga por un Route Handler propio bajo `app/panel/soporte/` con `requireOwnedTicket`.

### `webcloud` · Alojamientos y correo

- **Rutas:** `app/panel/web-cloud/**`.
- **Código y componentes:** `server/webcloud/**`, `components/panel/webcloud/**`.
- **Pruebas:** `tests/e2e/webcloud.spec.ts`.
- **Implementa el cliente real de Plesk:**
  - `server/providers/hosting/plesk.ts` y los ficheros nuevos de `server/providers/hosting/**`;
  - la interfaz `hosting/types.ts` solo se amplía.
- `requireOwnedSubscription(ctx, serviceId)` da la `SubscriptionRef`.
- La CLI de Plesk, siempre con `buildPleskCliCall` (lista blanca y parámetros en array).

### `dominios` · Mis dominios, registrar, transferir

- **Rutas:** `app/panel/dominios/**`.
- **Código y componentes:** `server/dominios/**`, `components/panel/dominios/**`.
- **Pruebas:** `tests/e2e/dominios.spec.ts`.
- **Implementa los clientes reales** de DonDominio, dinahosting y DNS:
  - `server/providers/registrar/dondominio.ts`, `dinahosting.ts`;
  - `server/providers/dns/real.ts` y ficheros nuevos en esas carpetas;
  - las interfaces solo se amplían.
- La ficha usa `requireOwnedDomainByName`, `registrarFor(domain)` y `dnsFor(domain)`.
- Registrador desconocido: `UNKNOWN_REGISTRAR_MESSAGE` + ticket.
- Zona externa: `EXTERNAL_DNS_MESSAGE` + solo lectura.

### `baremetal` · VPS, dedicados, licencias, IP y Otros

- **Rutas:** `app/panel/bare-metal/**`, `app/panel/otros/**`.
- **Código y componentes:** `server/baremetal/**`, `components/panel/baremetal/**`.
- **Pruebas:** `tests/e2e/baremetal.spec.ts`.
- **Listas:** `servicesIn(ctx.clientId, 'bare-metal', 'vps' | 'dedicated' | 'licenses' | 'ip' | 'baremetal-addon')` y `servicesIn(ctx.clientId, 'otros')`.
- Cambio de plan con `billing().quoteUpgrade` / `upgradeService`. Cancelación con `requestCancellation`.

### `compra` · Proceso de compra

- **Rutas:** `app/(site)/comprar/**`.
- **Código y componentes:** `server/compra/**`, `components/compra/**`.
- **Pruebas:** `tests/e2e/compra.spec.ts`.
- Tabla `checkout_sessions`. Si hacen falta columnas, se pide una migración a «base» o se añade una migración nueva propia (no se editan las existentes).
- Los botones «Contratar» de la web (`lib/whmcs.ts` `orderUrl`, `components/home/HostingPlans.tsx`, `PlanPicker.tsx`) pasan a `/comprar/?pid=…`. Es el único cambio permitido en ficheros de la web pública, y se documenta.
- La cuenta en la compra reutiliza `loginFlow`/`registerFlow` (`server/auth/flows.ts`) y su `safeNext` (`/comprar/…` ya está permitido).

## Ficheros compartidos: solo añadir

| Fichero | Qué se puede añadir |
|---|---|
| `components/panel/shell/nav-model.ts` | Ítems nuevos en el universo propio |
| `components/panel/ui/index.tsx`, `ui.module.css`, `components/panel/forms.module.css` | Componentes o clases nuevas genéricas (sin cambiar las que hay) |
| `lib/panel/status.ts`, `lib/panel/format.ts` | Estados y formatos nuevos |
| `server/providers/*/types.ts` | Métodos y tipos nuevos (con su simulado) |
| `server/providers/*/mock.ts`, `billing/mock-data.ts` | Datos de demo nuevos (sin cambiar ids existentes: las pruebas dependen de ellos) |
| `server/providers/index.ts` | Una fábrica nueva si un proveedor la necesita |
| `server/security/rate-limit.ts` | Reglas nuevas en `RATE_LIMITS` |
| `server/db/schema.ts` + migración nueva | Tablas o columnas nuevas |
| `NOTAS.md`, `README.md`, `docs/panel/decisions.md` | Puntos o secciones nuevas al final |
| `.env.example` | Variables nuevas (solo nombres) |

## Datos de la demo (simulado)

| Elemento | Valores |
|---|---|
| Acceso | `demo@cloudin.test` / `Cloudin-Demo-2026` (cliente 9001). Otro cliente para pruebas de propiedad: `otro@cloudin.test` (9002) |
| Servicios de 9001 | 5101 hosting Premium (Plesk s3), 5102 Starter, 5103 correo, 5201 CVPS 1, 5202 VPS KVM (sin módulo), 5203 dedicado suspendido, 5204 IP, 5205 licencia Plesk, 5301 SEO, 5302 securización WP, 5303 licencia cancelada |
| Dominios de 9001 | `panaderia-espiga-demo.es` (DonDominio, NS Cloudin), `blog-espiga-demo.com` (dinahosting), `espiga-demo.net` (sin registrador en WHMCS, descubierto en DonDominio), `espiga-demo.org` (desconocido, DNS de Cloudflare), `espiga-antigua-demo.es` (caducado) |
| Ajenos (9002) | Servicio 6101, dominio `taller-otro-demo.es`, ticket 703 |
