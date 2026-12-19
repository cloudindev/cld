# Panel de cliente: arquitectura

Fecha: 2026-12-19. Base construida en la rama `feat/panel`. Spec completa: `docs/panel-cliente.md`.

## 1. Una sola app

La web pública, el acceso, la compra y el panel viven en el mismo Next.js 15 (App Router):

| Parte | Rutas | Render |
|---|---|---|
| Web pública | `app/(site)/…` (todas las URL de siempre) | Estático (SSG), como con `output: 'export'` |
| Acceso | `/iniciar-sesion/`, `/registro/`, `/recuperar/` | Estáticas + Server Actions |
| Segundo factor | `/iniciar-sesion/verificar/` | Dinámica |
| Compra | `/comprar/…` (dentro de `(site)`) | Dinámica |
| Panel | `app/panel/…` → `/panel/…` | Dinámico (sesión en cada petición) |
| API | `/api/sesion/`, `/api/auth/salir/` | Dinámica |

- `app/layout.tsx` solo pone `<html>`, fuentes y estilos base.
- `app/(site)/layout.tsx` pone cabecera, pie, Google Analytics y Olabrain.
- `app/panel/layout.tsx` pone la cáscara del panel: nada de GA ni de Olabrain.
- Entre la web y el panel se navega con `<a>` (carga completa) para que el panel no herede los scripts de la web.
- `middleware.ts` solo comprueba que existe la cookie de sesión en `/panel`. La comprobación real (sesión viva en la base de datos) la hace el layout.
- `trailingSlash: true` sigue igual. Las páginas de autor del blog son ahora 301 reales (`next.config.ts`).

## 2. Capas del servidor (`server/`)

```
server/
  env.ts                  contrato de variables (zod) + isMocked()
  log.ts                  logs JSON sin datos personales
  crypto.ts               tokens, sha256, cookies firmadas, AES-GCM
  db/                     Drizzle + postgres-js (schema.ts, migrations/)
  auth/                   sesiones, acceso, alta, recuperación, TOTP, re-autenticación
  panel/                  contexto del panel, clasificación de productos, servicios, resumen
  guards/ownership.ts     guardas de propiedad (OBLIGATORIOS)
  security/               mismo origen (CSRF), límites de uso, metadatos de la petición
  audit/                  registro de auditoría
  validation/es.ts        NIF/NIE/CIF, CP, teléfono
  providers/              ÚNICO sitio que construye proveedores (index.ts)
    billing/              WHMCS: types.ts (puerto), http.ts (real), mock.ts, schemas.ts (zod)
    hosting/              Plesk: types.ts, plesk.ts (esqueleto + CLI en lista blanca), mock.ts
    registrar/            types.ts, dondominio.ts, dinahosting.ts (esqueletos), whmcs-module.ts, mock.ts, resolve.ts
    dns/                  types.ts, resolve.ts (NS → proveedor), real.ts (esqueletos), mock.ts
    payment/              types.ts, stripe.ts (esqueleto), mock.ts
```

## 3. El recorrido de una petición del panel

1. `requirePanelContext()` (páginas) o `requireActionContext()` (acciones):
   - lee la cookie `cld_session`;
   - busca la sesión viva;
   - carga la cuenta local y su `whmcsClientId`.
   - Una cuenta `mock` no vale con el WHMCS real, ni al revés.
2. Guarda de propiedad:
   - `requireOwnedService`, `…Domain`, `…DomainByName`, `…Ticket`, `…Invoice`, `…Contact`, `…PayMethod`, `…Subscription`;
   - recibe el id **sin validar** (de la URL o del formulario), lo valida con zod y comprueba que es del cliente;
   - si no lo es, audita `security.ownership_denied` y lanza `NotOwnedError`;
   - en páginas, `orNotFound()` lo convierte en el 404 del panel.
3. zod sobre cualquier otra entrada.
4. Acción sensible:
   - `isRecentlyAuthenticated(ctx)`, o devolver `needsReauth` y llevar al cliente a `/panel/confirmar/?next=…`;
   - `enforceRateLimit('sensitive', ctx.accountId)`;
   - después, `audit({...})` con antes y después (`redactSecrets` quita contraseñas y códigos).
5. Llamada al proveedor obtenido del registro (`billing()`, `hosting()`, `registrarFor(domain)`, `dnsFor(domain)`, `payments()`), siempre con los datos que devolvió el guarda.
6. Errores:
   - `ProviderError.customerMessage` es lo único que se enseña al cliente;
   - `writes_disabled` → `<WritesDisabledNotice />`.

## 4. Datos (Supabase, Drizzle)

Tablas (en `server/db/schema.ts`, migraciones en `server/db/migrations/`):

| Tabla | Para qué |
|---|---|
| `accounts` | Cuenta local ↔ `whmcs_client_id` / `whmcs_user_id`, `source` (whmcs/mock), TOTP cifrado |
| `sessions` | Token en sha256, caducidad, revocación, `mfa_verified_at`, `reauth_at`, IP y navegador |
| `recovery_codes` | Códigos de recuperación del 2FA (sha256, un solo uso) |
| `one_time_tokens` | Tokens de un uso (reservado para flujos propios de email) |
| `audit_log` | Quién, qué, sobre qué, antes/después, resultado, IP |
| `rate_limits` | Ventanas de los límites de uso (clave en sha256) |
| `checkout_sessions` | Carrito y pasos de la compra (líneas tipadas `CartItem`) |
| `idempotency_keys` | Que un doble envío no repita una acción |
| `notices` | Avisos del panel al cliente |

- RLS activado sin políticas y permisos retirados a `anon` y `authenticated`: la API pública de Supabase no llega a nada.
- Migraciones nuevas:
  1. editar `schema.ts`;
  2. `npm run db:generate -- --name <nombre>`;
  3. `npm run db:migrate` (usa `DIRECT_URL`).

## 5. Proveedores

Ver `server/providers/index.ts`.

| Interfaz | Real | Simulado | Estado del real |
|---|---|---|---|
| `Billing` (`billing/types.ts`) | `HttpBilling` | `MockBilling` | Completo. Probado en lectura contra WHMCS (directo y por reenviador) |
| `HostingProvider` (`hosting/types.ts`) | `createPleskHosting` | `MockHosting` | Esqueleto: lanza `not_configured` |
| `RegistrarProvider` (`registrar/types.ts`) | DonDominio, dinahosting, módulo de WHMCS | `MockRegistrar` | DonDominio y dinahosting: esqueletos. Módulo de WHMCS: hecho, encima de `Billing` |
| `DnsProvider` (`dns/types.ts`) | `createRealDns(kind)` | `MockDns(kind)` | Esqueletos |
| `PaymentProvider` (`payment/types.ts`) | `createStripePayments` | `MockPayments` | Esqueleto |

**Resolución por dominio:**
- `resolveRegistrar(domain)`:
  1. el registrador de WHMCS;
  2. si no tiene, se busca con `hasDomain` en DonDominio y luego en dinahosting;
  3. si no aparece, `unknown`: solo lectura + ticket.
- `dnsFor(domain)`: el proveedor sale de los servidores DNS (`resolveDnsKind`). Los externos son de solo lectura.
- Registros y transferencias nuevos: `newDomainRegistrar()` (DonDominio).

## 6. Interfaz

- **Cáscara:**
  - `components/panel/shell/PanelShell.tsx`;
  - menú como datos en `nav-model.ts`;
  - iconos lucide en `icons.tsx`.
- **Kit:** `components/panel/ui/index.tsx`.
  - Cabecera y tarjetas: `PageHeader`, `Card`, `Stat`.
  - Estados: `StatusBadge`, `DataTable` (fichas en móvil), `EmptyState`, `ErrorState`, `Notice`, `WritesDisabledNotice`, `Skeleton`.
  - Botones: `ButtonLink`, `buttonClass`, `OpenTicketButton`/`openTicketHref`.
  - Otros: `DefinitionList`, `UnderConstruction`, y `TabNav` (pestañas de las fichas).
- **Estilos:**
  - `styles/panel.css`: variables bajo `[data-panel]`;
  - `components/panel/ui/ui.module.css`;
  - `components/panel/forms.module.css`.
- **Formatos:**
  - `lib/panel/format.ts`: dinero, fechas, días y ciclos;
  - `lib/panel/status.ts`: estado de WHMCS → etiqueta y tono.
- **Estados de cada pantalla:**
  - carga: `app/panel/loading.tsx` o `loading.tsx` propio;
  - error: `app/panel/error.tsx`;
  - vacío: `EmptyState`;
  - 404: `app/panel/not-found.tsx`.

## 7. Pruebas

| Comando | Qué hace |
|---|---|
| `npm run verify` | `tsc` + ESLint + Vitest (adaptadores, reglas, guardas, seguridad) |
| `npm run e2e` | Playwright contra el servidor simulado (`tests/e2e/`) |
| `node tools/checks.mjs` | Rastrea la web por HTTP: enlaces rotos y recursos externos |
| `tools/*.mjs` | Pruebas de la web (gominolas, misiones, vídeo, Academy…). Aceptan `BASE_URL` |
| `npm run whmcs:check` | Lectura real de un cliente de WHMCS sin datos personales |
