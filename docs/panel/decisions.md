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

## 2026-12-19 · Compra (rama `feat/panel-compra`)

1. **La compra nueva solo se enseña si puede terminar.** Hace falta escribir en WHMCS (`AddClient`, `AddOrder`), así que los «Contratar» y buscadores de dominio de la web van a `/comprar/` solo con el WHMCS simulado o con `WHMCS_WRITE_ENABLED=true` (`lib/orderLinks.ts`). Si no, siguen yendo al carrito de WHMCS (respaldo), y `/comprar/` manda allí con el mismo producto o dominio. Se decide al compilar: las páginas públicas siguen siendo estáticas.
2. **Carrito en Postgres con cookie opaca** (`cld_cart`, sha256 en `checkout_sessions`), 30 días, retomable desde la cuenta. Un carrito con dueño solo lo usa esa cuenta (`canUseCart`); sin migración nueva (las columnas de la base bastan).
3. **Precios siempre de WHMCS**, recalculados antes de pedir. Dominios a 1 año (el precio de varios años de `GetTLDPricing` aún no se expone en `TldPrice`). Productos vendibles: `PLAN_IDS` y el extra pid 16.
4. **`AddOrder` exactamente una vez:** el carrito pasa de `open` a `submitted` con un UPDATE condicional antes de llamar; nunca se reintenta. Si WHMCS no responde, el carrito queda `failed` y se pide revisar «Pedidos» o abrir un ticket.
5. **Registrador de los dominios nuevos:** WHMCS `AddOrder` no tiene parámetro de registrador; después del pedido se llama a `UpdateClientDomain&registrar=dondominio` por cada `domainid`. Si falla, el pedido vale y queda auditado.
6. **Disponibilidad:** DonDominio (`newDomainRegistrar().checkAvailability`) y, si no está configurado o falla, `DomainWhois` de WHMCS (permitido hoy). Premium: no se vende desde la web.
7. **EPP de transferencias:** se piden en la revisión y van directos a `AddOrder`; no se guardan en el carrito.
8. **Pago con tarjeta:** importe = lo pendiente de la factura de WHMCS. Con Stripe configurado, Payment Element y, tras confirmar con Stripe que el PaymentIntent es de esa factura y está cobrado, `AddInvoicePayment` (método nuevo `Billing.recordInvoicePayment`). Si WHMCS no deja apuntarlo (interruptor o permiso), se audita como `skipped` y se dice al cliente que el pago está recibido. El cliente real de Stripe (`payment/stripe.ts`) sigue siendo del área de cuenta: la compra solo usa la interfaz. Sin Stripe, «Tarjeta» paga la factura desde el panel.
9. **IVA estimado** en la revisión (reglas en `server/compra/tax.ts`); manda la factura de WHMCS, cuyo total se enseña en la confirmación.
10. **La búsqueda de dominios va por POST** a `/comprar/buscar/` y se guarda en una cookie corta (`cld_dq`, ruta `/comprar/`), para que GA no vea el nombre buscado en la URL. `/comprar/dominio/?q=` se admite para enlaces desde el panel.
11. **Tras entrar o crear la cuenta en la compra, la redirección se hace en el servidor** (`redirect()` en la acción): al poner la cookie de sesión, Next vuelve a pintar «Tu cuenta» y el formulario desaparecería antes de navegar desde el navegador.

### Permisos y credenciales que necesita la compra

- WHMCS: `ValidateLogin`, `GetUsers` (entrar), `AddClient` (alta), `AddOrder`, `UpdateClientDomain` (registrador), **`AddInvoicePayment`** (nuevo: pagos con Stripe), `GetClientsDetails` y `GetInvoice` (ya permitidos).
- DonDominio: usuario de API con `domain/check` (y la IP del reenviador en su lista blanca). Sin él, `DomainWhois` de WHMCS.
- Stripe de Cloudin (opcional): `STRIPE_SECRET_KEY` y `NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY`, con el cliente real de `payment/stripe.ts` (que guarde `invoiceId` en los metadatos del PaymentIntent).
