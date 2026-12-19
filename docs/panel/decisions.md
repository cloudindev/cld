# Panel de cliente: decisiones

Cada decisión, con su fecha. Solo se añade al final.

## 2026-12-19 · Base (rama `feat/panel`)

1. **Todo en el repositorio de la web** (decisión del propietario).
   - El panel está en `cloudin.pro/panel`, con el acceso dentro de la web.
   - Se quita `output: 'export'`: la app corre en Vercel con servidor.
   - Las páginas públicas siguen siendo estáticas (SSG): ninguna lee cookies ni cabeceras.
   - Se separan con grupos de rutas: `app/(site)` (cabecera, pie, GA, Olabrain) y `app/panel` (su propia cáscara).
   - Las URL no cambian.
2. **Redirecciones reales.** `/blog/author/admin_cdin/` y `/blog/author/breno/` pasan a ser 301 a `/` en `next.config.ts`, como en el original. Antes eran páginas con meta refresh, porque una web estática no puede redirigir.
3. **Sin scripts de la web en el panel.**
   - Ni Google Analytics ni Olabrain: GA vería rutas con datos del cliente (dominios, ids).
   - Entre la web y el panel se navega con `<a>`. El acceso termina con `window.location`, no con una navegación de cliente.
4. **Acceso con WHMCS.**
   - Email y contraseña se validan con `ValidateLogin`.
   - El cliente se obtiene con `GetUsers` (respaldo: `GetClients` por email exacto).
   - En el primer acceso se crea la cuenta local `accounts`, enlazada al `whmcs_client_id`.
   - No se guarda ninguna contraseña.
   - Sesión en base de datos con cookie opaca `cld_session` (httpOnly, Secure, SameSite=Lax). Con «Recordarme» dura 30 días; sin marcar, 12 horas.
   - 2FA TOTP propio y opcional, con el secreto cifrado (AES-256-GCM) y códigos de recuperación.
5. **Alta y recuperación.**
   - `/registro/` crea el cliente con `AddClient` detrás de `WHMCS_WRITE_ENABLED`.
   - `/recuperar/` usa `ResetPassword`, que envía el email de WHMCS; la contraseña se cambia en la página de WHMCS.
   - Con el interruptor apagado, las dos pantallas lo dicen y enlazan al área de WHMCS.
6. **Pista de sesión.**
   - La cabecera de la web (estática) solo llama a `/api/sesion/` si existe la cookie no sensible `cld_hint`.
   - Sin sesión, el HTML es idéntico al de antes.
7. **Proveedores.**
   - Un solo registro (`server/providers/index.ts`) construye todos.
   - Interruptores `USE_MOCK_PROVIDERS` y `MOCK_*`.
   - Escrituras detrás de `WHMCS_WRITE_ENABLED`, `PLESK_WRITE_ENABLED` y `REGISTRAR_WRITE_ENABLED`, apagadas.
   - El simulado permite escribir (en memoria) salvo `MOCK_WRITES_DISABLED=true`.
   - Sin credenciales, cada proveedor es un «no configurado» que lanza `not_configured` sin llamar a nada.
8. **WHMCS desde Vercel por el reenviador de IP fija** (el de OLA, decisión de OLA del 2026-11-07).
   - Mismo cuerpo, con el destino en `X-Target-Url`.
   - El token va en la cabecera `X-Ola-Token` y en el campo `ola_proxy_token` del cuerpo.
   - En local se puede llamar directo con `WHMCS_DIRECT=true`.
   - Comprobado hoy, en lectura, por las dos vías (`npm run whmcs:check`).
9. **Contraseñas de servicio.**
   - `GetClientsProducts` las devuelve en claro.
   - El adaptador quita, antes de validar, toda clave con nombre de secreto (`stripSecrets`), y los esquemas zod descartan lo no declarado.
   - Hay una prueba que lo comprueba.
10. **Errores 403 de permisos.** WHMCS responde HTTP 403 con su JSON cuando falta un permiso. Se clasifica como `permission_denied` y la interfaz dice «todavía no disponible».
11. **Clasificación de productos.**
    - Por tipo y módulo del catálogo (`GetProducts`), y si no, por servidor, nombre y grupo (`server/panel/classify.ts`).
    - Los grupos de agencia mezclan alojamientos y servicios, por eso no basta el grupo.
    - Licencias de plugins, SSL y «Registro de dominio» facturados como producto van a Otros.
12. **Registradores.**
    - Los dominios nuevos se registran y transfieren con DonDominio.
    - Dominios existentes:
      1. el registrador de WHMCS;
      2. si no tiene, se descubre con `hasDomain` en DonDominio y luego en dinahosting;
      3. otro módulo de WHMCS: acciones Domain* de WHMCS;
      4. si no aparece: solo lectura + ticket.
13. **DNS por servidores DNS.**
    - `ns*.cloudinhosting.com` → Plesk; los de DonDominio y dinahosting → su API.
    - Mezclados o de terceros → «DNS externo», de solo lectura.
14. **Propiedad.**
    - Guardas obligatorios antes de cualquier llamada.
    - Un intento sobre algo ajeno se audita y responde con el 404 del panel.
    - Como el panel se transmite por partes (`loading.tsx`), la cabecera HTTP puede salir ya con 200 cuando el guarda decide. Se pinta el 404 con `noindex`, sin ningún dato del recurso. Se prefirió eso a quitar los estados de carga.
15. **Límites de uso en Postgres.**
    - Tabla `rate_limits`, con un UPSERT atómico y claves en sha256.
    - Si la base de datos falla, se usa la memoria.
    - `RATE_LIMITS_RELAXED=true` multiplica por 100, solo con el WHMCS simulado (Playwright).
16. **CSRF.**
    - Las Server Actions ya las protege Next (Origin = Host).
    - Los Route Handlers que escriben llaman a `assertSameOrigin()`.
    - Cerrar sesión solo con POST.
17. **Supabase.** RLS activado sin políticas y permisos retirados a `anon` y `authenticated`. La app entra como dueña de las tablas.
18. **Diseño.**
    - Barra superior marina (`#01213a`) con los cinco universos y el activo subrayado en cian (`#00fcef`).
    - Menú lateral claro, con el activo en pastel turquesa (`#e4f1f2`) y borde `#09c1b8`.
    - Poppins en el texto y Oswald en las cifras.
    - CSS Modules. Iconos `lucide-react`, la única dependencia de interfaz nueva.
    - En móvil, el menú es un cajón y las tablas pasan a fichas.

## Permisos de WHMCS que faltan (comprobado el 2026-12-19)

La credencial actual solo lee: `GetProducts`, `GetClients`, `GetClientsDetails`, `GetClientsProducts`, `GetClientsDomains`, `GetInvoices`, `GetInvoice`, `GetTLDPricing` y `DomainWhois`.

Denegados hoy, y que el panel ya usa, por grupo:

- **Acceso:** `ValidateLogin`, `GetUsers`, `CreateSsoToken`, `ResetPassword`, `AddClient`.
- **Cliente:** `UpdateClient`, `GetContacts`, `AddContact`, `UpdateContact`, `DeleteContact`.
- **Facturación:**
  - formas de pago: `GetPayMethods`, `AddPayMethod`, `UpdatePayMethod`, `DeletePayMethod`, `GetPaymentMethods`;
  - saldo y movimientos: `GetCredits`, `GetTransactions`, `ApplyCredit`.
- **Pedidos:** `GetOrders`, `AddOrder`.
- **Tickets:** `GetTickets`, `GetTicket`, `GetSupportDepartments`, `OpenTicket`, `AddTicketReply`, `UpdateTicket`, `GetTicketAttachment`.
- **Servicios:** `GetClientsAddons`, `UpgradeProduct`, `ModuleChangePw`, `AddCancelRequest`.
- **Dominios:**
  - `DomainGetNameservers`, `DomainUpdateNameservers`;
  - `DomainGetLockingStatus`, `DomainUpdateLockingStatus`;
  - `DomainRequestEPP`, `DomainGetWhoisInfo`, `DomainUpdateWhoisInfo`;
  - `DomainToggleIdProtect`, `DomainRenew`, `UpdateClientDomain`.

**Cómo se activa:**
1. Se crea un rol de API propio del panel en WHMCS con esos permisos.
2. Se añaden a la lista blanca la IP del reenviador y la de desarrollo.
3. Se activa `WHMCS_WRITE_ENABLED=true` acción por acción, con aprobación del propietario.

Sin `ValidateLogin` y `GetUsers`, el acceso real responde «el acceso desde la web todavía se está activando» y enlaza a WHMCS. En modo simulado funciona todo.

## 2026-12-19 · Bare Metal y Otros (rama `feat/panel-baremetal`)

1. **Proveedor de infraestructura propio del área.** `InfraProvider` (`server/providers/infra/types.ts`) con encendido, consola, reinstalación y snapshots. Se elige con `INFRA_PROVIDER` (`none` | `mock`), leída en `infra/config.ts` para no tocar `server/env.ts`. Sin valor: `mock` con `USE_MOCK_PROVIDERS=true` y `none` en los demás casos. No hay cliente real: los VPS KVM y dedicados no tienen módulo en WHMCS y no se sabe aún el proveedor ni su API. Con `none`, cada gestión es un ticket.
2. **`ProviderName` amplía con `infra`** (`server/providers/errors.ts`, una línea) para que los errores de este proveedor sigan el contrato común. `server/providers/index.ts` añade la fábrica `infra()`.
3. **Qué pide confirmar la identidad:** cancelar un servicio, apagar, abrir la consola, reinstalar, restaurar y borrar snapshots. Reiniciar y crear snapshots solo piden la casilla o el nombre; el cambio de plan, la casilla (genera una factura, no borra nada). Todas auditadas con antes y después; límite `sensitive` para las que piden identidad y `write` para el resto.
4. **Planes a los que se puede cambiar:** mismo grupo, mismo tipo y misma sección del panel, con precio en el ciclo del servicio. La API de WHMCS no da los «upgrade packages» de cada producto; si WHMCS no admite el cambio, `calconly` lo rechaza. Solo cambios de producto, no de opciones configurables.
5. **Cancelaciones ya pedidas** se leen del registro de auditoría (`baremetal.service.cancel`, último año): WHMCS no tiene una acción de cliente para listarlas. Con el simulado, en memoria.
6. **Idempotencia** con la tabla `idempotency_keys` (token por formulario que cambia tras cada respuesta): un doble clic no repite un pedido, una cancelación ni una operación de la máquina. El enlace de la consola no se guarda.
7. **Sin `revalidatePath` en las acciones del área.** Con el panel transmitido por partes, la respuesta de la acción no terminaba (y `router.refresh()` se cancelaba a veces). Las operaciones de la máquina devuelven el estado nuevo (`InfraOk.live`) y la pantalla lo pinta; cambio de plan y cancelación enseñan su propio resultado.
8. **Campos personalizados con nombre de secreto** (contraseña de root, clave de licencia, usuario…) nunca se pintan. Recomendación para «base»: filtrarlos también en el adaptador de WHMCS (`toService`), porque hoy llegan al objeto `Service` del servidor.
9. **Lo anterior, plegado.** En el WHMCS real hay 875 servicios en Otros (563 activos; el resto, cancelados, terminados o completados): las listas enseñan arriba los activos, suspendidos y pendientes, y el resto en «Dados de baja o finalizados».

**Permisos de WHMCS que usa el área** (ya en la lista de arriba): `GetClientsAddons` (comprobado hoy: denegado), `UpgradeProduct` y `AddCancelRequest` (no se prueban porque escriben). Lecturas que ya funcionan: `GetProducts`, `GetClientsProducts`, `GetInvoices`, `GetInvoice`.
