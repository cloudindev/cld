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

## 2026-12-19 · Dominios (rama `feat/panel-dominios`)

1. **Clientes reales escritos con la documentación oficial, probados solo con respuestas simuladas.**
   - DonDominio: API Simple-POST v1.0.27 (https://dondominio.dev/es/api/docs/api/). Registrador con `domain/*` y zona, redirecciones y parking con el módulo `service` (`serviceName` = el dominio).
   - dinahosting: https://dinahosting.com/api/documentation, petición «Simple» con `responseType=Json`. Sin DNSSEC, sin CAA y sin «zona por defecto» en su API: no se ofrecen. Los SRV, solo con su lista cerrada de servicios. La forma exacta del JSON de `Domain_Zone_GetAll` y `Domain_Contacts_GetAll` no está en la documentación pública: el adaptador acepta varias claves y hay que comprobarlo en la primera lectura real.
   - DNS de Plesk: REST v2 (`/api/v2/dns/records`), buscando el servidor de la zona en `PLESK_SERVERS`; restaurar con la CLI `dns --reset` (única llamada CLI del área, con la zona validada). Antes de cambiar o borrar un registro se comprueba que su id está en la zona del dominio.
2. **`REGISTRAR_API_LIVE`** (apagado): sin él los clientes reales de DonDominio y dinahosting no hacen ninguna llamada, ni de lectura. Motivo: hay credenciales de dinahosting en `.env.local` que nunca se han probado y DonDominio bloquea cuentas tras errores. Mientras tanto, los dominios sin registrador conocido salen como «registrador no conectado» (solo lectura + ticket). La primera prueba real: lectura de un dominio, con la IP en la lista blanca del registrador.
3. **Reenviador para los registradores:** `REGISTRAR_PROXY_URL` + `REGISTRAR_PROXY_TOKEN`, mismo protocolo que el de WHMCS. El reenviador de OLA tiene el destino fijado a WHMCS, así que hace falta otra instancia (o ampliar sus destinos) para DonDominio y dinahosting desde Vercel.
4. **Servidores DNS reales.** Con proveedores reales, la zona se decide por los NS del DNS público (1.1.1.1 y 8.8.8.8), no por los guardados en WHMCS. Las zonas externas se leen por DNS público (nombres habituales: apex, www, mail, _dmarc, autodiscover…), en solo lectura.
5. **Renovar = factura de WHMCS** (`DomainRenew`), no renovación directa en el registrador: así se cobra al cliente. Hoy falta el permiso, y la pantalla lo dice.
6. **Capacidades por zona:** Plesk, registros y restaurar (las redirecciones de un dominio alojado se hacen en el alojamiento, área Web Cloud); DonDominio, registros, restaurar, redirecciones web y parking; dinahosting, registros, redirecciones web y parking (solo activar). Ninguna API de las tres da redirecciones de correo por dominio: la pestaña lo explica y lleva a Web Cloud › Correo.
7. **Disponibilidad y precio para la compra:** `server/dominios/availability.ts` (`searchDomains`, `checkTransfer`, `tldPrices`, `checkoutHref`). Precio de venta de `GetTLDPricing`; el de DonDominio es coste y no se enseña. Si DonDominio no está conectado se usa `DomainWhois` de WHMCS. Contrato con la compra: `/comprar/?dominio=<ASCII>&tipo=registro|transferencia[&anos=N]`; el authcode lo pide la compra.
8. **Tras una acción, recarga de página con aviso** (`DomainFlash`, `sessionStorage`). Con `revalidatePath` el formulario se quedaba en «Guardando…» y con `router.refresh()` los datos nuevos no siempre se pintaban: en `next start` el refresco suave de las páginas del panel acaba a menudo en `ERR_ABORTED` (pasa también en páginas de la base, p. ej. `/panel/facturas/`). Conviene que la base lo revise; en `next dev` no pasa.
9. **El inicio de sesión cuenta como confirmación de identidad** durante 10 minutos (decisión de la base). Las pruebas de re-autenticación del área están en Vitest; Playwright pasa por `/panel/confirmar/` en la de servidores DNS.

### Permisos y credenciales que necesita el área

- **WHMCS** (además de los de la base): `DomainGetNameservers`, `DomainUpdateNameservers`, `DomainGetLockingStatus`, `DomainUpdateLockingStatus`, `DomainRequestEPP`, `DomainGetWhoisInfo`, `DomainUpdateWhoisInfo`, `DomainToggleIdProtect` (solo para dominios con otro módulo de registrador), `DomainRenew` y `UpdateClientDomain`.
- **DonDominio:** usuario y contraseña de API de Cloudin, con la IP del reenviador en su lista blanca.
- **dinahosting:** acceso a la API activado y la IP del reenviador dada de alta (las credenciales del `.env.local` están sin probar).
- **Plesk:** `PLESK_SERVERS` con una clave por servidor (la misma que Web Cloud).
