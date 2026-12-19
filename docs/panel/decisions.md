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

## 2026-12-19 · Cuenta y facturación (rama `feat/panel-cuenta`)

1. **Facturas.**
   - La lista lee hasta 250 facturas (`GetInvoices`) y filtra y pagina en el servidor (estado y año): WHMCS no filtra por fecha.
   - Los borradores (`Draft`) no se enseñan, como en el área de cliente de WHMCS.
   - Funciona hoy con el WHMCS real, en lectura (comprobado con `npx tsx tools/panel/cuenta-check.ts`, sin datos personales).
2. **PDF.**
   - Con el permiso `CreateSsoToken` y `WHMCS_WRITE_ENABLED`, «Descargar PDF» abre el PDF original de WHMCS (`dl.php?type=i&id=`) con un acceso de un solo uso.
   - Si no se puede (hoy, o en la demo), se sirve una **copia imprimible** con los datos de `GetInvoice`: HTML propio, todo escapado y con una CSP estricta. El navegador la guarda como PDF.
   - El emisor sale del aviso legal de la web.
3. **Pagar una factura,** de lo más directo a lo menos:
   1. **Saldo a favor:** `ApplyCredit`, por lo que alcance.
   2. **Tarjeta guardada predeterminada:** `CapturePayment`. WHMCS no deja elegir la forma de pago por la API: se cobra la predeterminada.
   3. **Tarjeta nueva con Stripe Elements:**
      - un PaymentIntent por el pendiente que dice WHMCS;
      - el navegador confirma;
      - el servidor relee el PaymentIntent en Stripe, exige que sea de esa factura y esté cobrado, y lo anota con `AddInvoicePayment` (transid = `pi_…`), una sola vez.
      - **Antes de cobrar se exige `WHMCS_WRITE_ENABLED`:** nunca se cobra algo que luego no se pueda anotar.
   4. **Transferencia:** datos de `CLOUDIN_BANK_TRANSFER_*`, porque la API no da los de la pasarela `banktransfer`.
   5. **Área de cliente de WHMCS por SSO:** solo como último recurso (`POST /panel/facturas/<id>/whmcs/`, mismo origen) y nunca en la demo.
4. **Stripe sin SDK.**
   - Cliente propio por HTTP en `server/providers/payment/stripe-http.ts`. Sin dependencia nueva: así no cambian el `package-lock` ni el `node_modules` que comparten los worktrees.
   - Versión fija de la API (`2024-06-20`) y claves de idempotencia en las creaciones.
   - Un cliente de Stripe por cliente de WHMCS, buscado por `metadata.whmcs_client_id`.
   - Se añadió `getSetupIntent` al puerto `PaymentProvider` (y a su simulado).
5. **Tarjetas guardadas en WHMCS.**
   - `AddPayMethod` de tipo `RemoteCreditCard`, pasarela `stripe`, con `remote_token` = `{"customer":"cus_…","method":"pm_…"}` (formato del módulo de Stripe de WHMCS).
   - **Pendiente de verificar en un WHMCS de pruebas:** `remote_token` no aparece en la referencia pública de `AddPayMethod`.
   - El número de tarjeta nunca pasa por Cloudin.
6. **Cuenta bancaria (SEPA).**
   - IBAN validado (longitud por país y mod 97) y orden de domiciliación aceptada.
   - El IBAN va directo a WHMCS. No se guarda en la base de datos, no se registra, y en la auditoría queda enmascarado.
   - **Aviso para «base»:** el adaptador manda `bank_code` vacío y la referencia de `AddPayMethod` lo marca obligatorio para `BankAccount`. Habrá que mandar el BIC o la entidad cuando se active.
7. **Datos de facturación.**
   - `UpdateClient` con NIF/NIE/CIF validado en España.
   - En otros países de la UE, NIF-IVA con la forma del país y consulta a **VIES** (API REST oficial, 5 s, nunca lanza):
     - «no existe» bloquea el guardado;
     - «VIES no responde» guarda y avisa.
   - Con el WHMCS simulado se usa un VIES simulado (las pruebas no salen a Internet).
   - El email no se cambia desde aquí: es el de acceso (ticket a Facturación).
8. **Contraseña.** La API de WHMCS 8 no permite fijar la contraseña de un usuario: `UpdateClient` ya no la admite y `UpdateUser` no tiene ese campo. «Cambiar contraseña» pide a WHMCS su email de cambio (`ResetPassword`).
9. **2FA y sesiones.**
   - Se usan las funciones de `server/auth/totp.ts`.
   - Al activar el 2FA, la sesión actual se marca como verificada (si no, el cliente quedaría fuera al instante).
   - Desactivarlo o regenerar los códigos pide un código de la aplicación o de recuperación.
   - Sesiones: lista de las vivas de la cuenta, cerrar una o todas las demás (las consultas filtran siempre por `account_id`).
10. **Seguridad de las acciones** (`server/cuenta/run.ts`):
    - confirmación reciente en todo lo que cambia datos de la cuenta o formas de pago;
    - límites de uso (`sensitive`, `payment`, `vies`, nuevos en `RATE_LIMITS`);
    - auditoría de éxitos, fallos y omitidos;
    - el interruptor apagado o un permiso que falta se muestran como «todavía no disponible» con «Abrir ticket»;
    - las operaciones (`server/cuenta/services.ts`) vuelven a comprobar la propiedad aunque ya pasaron por el guarda.
    - Guarda propia para pedidos (`server/cuenta/orders.ts`).
11. **Sin refresco por el router tras una acción.**
    - Con `revalidatePath` o `router.refresh()`, la actualización de la página actual se quedaba colgada a veces en el navegador (servidor bien, respuesta completa, sin commit).
    - Pasaba también con `router.refresh()` en `/panel/`.
    - Las acciones del área recargan la página entera al terminar bien, con el resultado como aviso de un solo uso (`components/panel/cuenta/flash.tsx`).
    - Lo mismo pasa a veces con la navegación de cliente (`Link`) entre páginas del panel con la máquina cargada: los filtros y el paginador de facturas son enlaces normales (carga completa).
    - **Conviene que «base» lo revise** en la cáscara (prefetch de los enlaces del menú).

### Permisos de WHMCS que necesita el área (además de los ya listados)

`CapturePayment` y `AddInvoicePayment` (nuevos en el puerto `Billing`), y para el área: `UpdateClient`, `GetContacts`, `AddContact`, `UpdateContact`, `DeleteContact`, `GetPayMethods`, `AddPayMethod`, `UpdatePayMethod`, `DeletePayMethod`, `GetPaymentMethods`, `GetCredits`, `GetTransactions`, `ApplyCredit`, `GetOrders`, `CreateSsoToken` y `ResetPassword`. Comprobado hoy en lectura: `GetPayMethods`, `GetContacts`, `GetOrders`, `GetCredits`, `GetTransactions` y `GetPaymentMethods` responden `permission_denied`.


## 2026-12-19 · Soporte (rama `feat/panel-soporte`)

1. **Envío por Route Handlers, no Server Actions.** Las Server Actions admiten 1 MB por defecto y los adjuntos llegan a 3 MB. Cambiar `serverActions.bodySizeLimit` en `next.config.ts` habría tocado la base. Cada POST llama a `assertSameOrigin()` y a `requireActionContext()`. Con `Accept: application/json` responde JSON; sin JavaScript, redirige con 303.
2. **Límites de los adjuntos:** 3 archivos, 2 MB cada uno y 3 MB en total. Tipos: JPG, PNG, GIF, PDF, TXT, LOG y ZIP, comprobando también la firma del contenido. Salen de los 4,5 MB por petición de Vercel y de los 8 MB habituales de `post_max_size` en WHMCS, que recibe el archivo en base64 dentro de un JSON en base64 (unas 1,8 veces el tamaño). Los tipos deben coincidir con «Allowed File Attachment Types» de WHMCS.
3. **Descarga de adjuntos.** Además de `requireOwnedTicket`, el mensaje y el índice deben ser de ese ticket (`attachmentRequest`). El primer mensaje de `GetTicket` (`replyid` 0) se pide con `type=ticket` y el id del ticket; las respuestas, con `type=reply`. Siempre `Content-Disposition: attachment`, `nosniff` y `Content-Security-Policy: default-src 'none'; sandbox`. Los tipos que no son imagen, PDF, texto o ZIP van como `application/octet-stream`.
4. **Mensajes como texto.** Se quitan las etiquetas HTML reales, luego se decodifican las entidades y todo se pinta con React como texto. Solo se enlazan las URL http/https.
5. **Departamentos.** `GetSupportDepartments` con `ignore_dept_assignments` devuelve también los ocultos al cliente, y WHMCS no dice cuáles son. `SUPPORT_DEPARTMENT_IDS` (opcional) limita los que se ofrecen; el servidor rechaza un id que no esté en la lista.
6. **Contador del menú.** `PanelShell` recibe `itemBadges` (un nodo por href) y el layout pasa `<SupportNavBadge>` dentro de `<Suspense>`. Son tres líneas en ficheros de la base (`PanelShell.tsx` y `app/panel/layout.tsx`), sin cambiar nada de lo que había. Cuenta los tickets «Answered» (respuesta nueva).
7. **Fallback sin permisos o con escrituras apagadas.** Se enlaza a `supporttickets.php`, `submitticket.php` y `viewticket.php?tid=` del área de clientes (`WHMCS_CLIENT_AREA_URL`) y al teléfono. No se usa `WritesDisabledNotice` porque manda a abrir un ticket.
8. **Error encontrado en la base (pendiente de «base»).** Next compila las páginas y los Route Handlers en capas distintas, cada una con su copia de `server/providers/errors.ts`. El registro de proveedores vive en `globalThis` y lo crea la primera capa que lo usa. Por eso un `ProviderError` lanzado por ese proveedor no pasa `instanceof` en la otra capa. Visto con `next start`: un `writes_disabled` en un Route Handler salía como error genérico (HTTP 500).
   - Soporte usa `providerErrorOf()` (`server/soporte/errors.ts`), que lo reconoce por su forma.
   - Propuesta para «base»: que `isProviderError` haga lo mismo (`name === 'ProviderError'` y `kind` de texto), para que lo aprovechen todas las áreas.
9. **Lista sin precarga.** Los enlaces de la lista de tickets llevan `prefetch={false}`: cada ficha es un `GetTicket` a WHMCS por el reenviador.
10. **Datos de demo añadidos** (sin cambiar ids existentes): tickets 704 y 705 del cliente 9001, con adjuntos.

## 2026-12-19 · Web Cloud (rama `feat/panel-webcloud`)

1. **Cliente real de Plesk** (`server/providers/hosting/plesk-*.ts`), con la documentación de Plesk Obsidian y probado solo contra un Plesk falso (no hay claves de Cloudin):
   - REST `/api/v2` con `X-API-Key`: `ftpusers`, `databases`, `dbusers`, `dbservers`, `domains`, `extensions`, `dns/records`, `cli/<utilidad>/call`.
   - XML `agent.php` con la cabecera `KEY` (la misma clave): `webspace` (datos, límites, consumo, hosting, ajustes de PHP), `mail`, `subdomain`, `site-alias`, `protected-dir`, `php-handler`, `backup-manager`.
   - CLI por REST, solo con `buildPleskCliCall`: `extension --exec wp-toolkit|letsencrypt`, `spamassassin`, `pleskbackup`, `dns --reset`. Fuera `pleskrestore`. Un valor que empiece por «-» cuenta como opción y se rechaza.
   - XML construido con un escapado propio (`plesk-xml.ts`): ningún dato del cliente puede abrir o cerrar etiquetas.
   - **A verificar con el primer servidor real:** el formato JSON de `wp-toolkit --list`, la salida de `spamassassin --info`, el campo `opt` de los registros SRV/CAA, el elemento de la fecha fin de la autorrespuesta (no se envía) y la lista de `backup-manager`.
2. **Servidor y suscripción.** `PLESK_SERVERS` admite `hostnames`: si el `serverid` de WHMCS no está, se busca por `serverhostname`. La suscripción es el dominio del servicio; si WHMCS sabe el usuario del sistema y no coincide con el `ftp_login` de Plesk, no se toca nada (`not_found`).
3. **Aislamiento dentro del servidor.** La clave es de administrador y los ids de Plesk son de todo el servidor: antes de cambiar o borrar un buzón, usuario FTP, base de datos, usuario de BD, subdominio, alias, carpeta protegida, instancia de WordPress o registro DNS, se lista lo de ESA suscripción (o zona) y se exige que esté. Los subdominios y alias se borran por id.
4. **Restaurar copias, por ticket.** `pleskrestore` bloquearía la llamada varios minutos y sobrescribe web y correo; el panel ofrece «Pedir restauración» con la fecha de la copia. Listar y crear copias sí van por la API.
5. **Acciones sensibles de Web Cloud:** borrar buzón, cuenta FTP, base de datos, usuario de BD o subdominio (borra su carpeta), y cambiar la contraseña del alojamiento. Piden identidad confirmada en los últimos 10 minutos, cuentan en el límite `sensitive` y se auditan. El resto de escrituras cuentan en `write` y también se auditan (sin contraseñas). Suspendido = solo lectura.
6. **DNS de Plesk para el área de Dominios.** `dns('plesk')` construye `PleskDns` (`hosting/plesk-dns.ts`) en vez del esqueleto de `dns/real.ts` (cambio de una rama en `server/providers/index.ts`). Busca la zona en los servidores de `PLESK_SERVERS`. Solo ofrece `records` y `reset` (`PLESK_DNS_CAPABILITIES`): en Plesk las redirecciones web y de correo no son DNS. Cambiar un registro = alta del nuevo y baja del viejo (REST no tiene PUT).
7. **Recarga tras guardar.** En Next 15.5 ni `revalidatePath` (la transición de la acción no terminaba) ni `router.refresh()` ni `router.replace` a la misma ruta repintaban estas fichas de forma fiable tras una Server Action. Por eso, tras un «ok», el formulario guarda el aviso en `sessionStorage` y recarga la página (`FlashNotice` lo enseña). Los formularios envían con `onSubmit` + `startTransition` para que React no vacíe los campos cuando la respuesta es un error de validación.
8. **Ficha de un buzón por consulta** (`…/correo/buzon/?direccion=`), no por segmento: un segmento que acaba en «.es» Next lo trata como fichero (no le añade la barra final) y la navegación fallaba. Ojo, área de Dominios: `/panel/dominios/<dominio>/` tiene el mismo riesgo con `Link`. Los enlaces a la ficha del buzón son `<a>`: la navegación del router a esa ficha se abortaba.

**Permisos y credenciales que faltan para Web Cloud:** `PLESK_SERVERS` (clave de API de cada servidor, API remota activada, IP del panel y del reenviador permitidas; extensiones WP Toolkit y Let's Encrypt), `PLESK_WRITE_ENABLED=true` cuando el propietario lo apruebe, y `ModuleChangePw` en WHMCS para la contraseña del alojamiento.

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

## 2026-12-19 · Integración (rama `feat/panel`)

1. **Orden del merge y numeración.** cuenta → soporte → webcloud → dominios → baremetal → compra, con `--no-ff`. Los conflictos fueron solo de documentación (añadidos), `.env.example` y `server/security/rate-limit.ts` (reglas de cuenta y de compra juntas). NOTAS: 47 cuenta, 48 soporte, 49 Web Cloud, 50 Dominios, 51 Bare Metal, 52 compra, 53 integración. Ninguna rama trae migraciones ni dependencias nuevas: el esquema de Supabase no cambia.
2. **Un solo cliente de DNS de Plesk.** Había dos (Web Cloud y Dominios). Se queda el de Web Cloud (`hosting/plesk-dns.ts`: transporte común con registro de llamadas y CLI en lista blanca) con la conversión de Dominios (`dns/plesk-dns.ts`), que es la que entiende su interfaz (SRV «peso puerto destino»). Hay que comprobar con el primer servidor real si `POST /api/v2/dns/records` quiere el nombre completo con punto final (lo que se envía) o relativo.
3. **`ProviderError` entre capas.** Arreglo en la base del problema que vio Soporte: marca `Symbol.for('cloudin.ProviderError')` y `static [Symbol.hasInstance]`. `server/soporte/errors.ts` sigue funcionando (ahora su primera rama ya acierta siempre).
4. **Secretos en campos personalizados.** El adaptador de WHMCS quita los campos cuyo nombre parece un secreto (contraseña, clave, token, PIN, licencia, EPP…). Bare Metal mantiene su filtro, más amplio, para lo que enseña.
5. **`bank_code`.** WHMCS lo exige en `AddPayMethod` de tipo `BankAccount`: se saca del IBAN (en España, la entidad; en el resto, los 4 primeros caracteres del BBAN).
6. **Compra: navegación completa tras cada paso.** Reproducido en `next start` (también con la rama de la compra sola): tras una Server Action que redirige a la misma página con la cookie del carrito recién escrita, el router de Next 15.5 a veces no aplica la respuesta (que llega entera) y el formulario se queda pendiente. Se captura la redirección en el cliente y se hace `window.location.assign`. Es el mismo síntoma que vieron Cuenta, Web Cloud, Dominios y Bare Metal con `router.refresh()`/`revalidatePath`; cada área ya recarga entera tras guardar. Cuando se actualice Next, revisar si se puede volver a la navegación suave.
7. **Entrega Dominios → compra.** Se mantiene el contrato de Dominios (`/comprar/?dominio=&tipo=registro|transferencia`) y `/comprar/` lo traduce a la búsqueda (`/comprar/dominio/?q=`). Los años (`anos`) se ignoran: la compra vende 1 año.

### Permisos de WHMCS que siguen faltando (todas las áreas)

`ValidateLogin`, `GetUsers`, `AddClient`, `CreateSsoToken`, `ResetPassword`, `UpdateClient`, `GetContacts`, `AddContact`, `UpdateContact`, `DeleteContact`, `GetPayMethods`, `AddPayMethod`, `UpdatePayMethod`, `DeletePayMethod`, `GetPaymentMethods`, `GetCredits`, `GetTransactions`, `ApplyCredit`, `CapturePayment`, `AddInvoicePayment`, `GetOrders`, `AddOrder`, `GetTickets`, `GetTicket`, `GetSupportDepartments`, `OpenTicket`, `AddTicketReply`, `UpdateTicket`, `GetTicketAttachment`, `GetClientsAddons`, `UpgradeProduct`, `ModuleChangePw`, `AddCancelRequest`, `DomainGetNameservers`, `DomainUpdateNameservers`, `DomainGetLockingStatus`, `DomainUpdateLockingStatus`, `DomainRequestEPP`, `DomainGetWhoisInfo`, `DomainUpdateWhoisInfo`, `DomainToggleIdProtect`, `DomainRenew`, `UpdateClientDomain`.

## 2026-12-19 · Revisión de seguridad (rama `feat/panel`)

1. **Estado del dominio antes que el proveedor.** Que el dominio esté en la lista de WHMCS del cliente no basta: una fila pendiente (pedido sin pagar), cancelada, transferida, fraudulenta o caducada puede ser de un dominio que hoy es de otro. Solo `Active`, `Grace` y `Redemption` llegan al registrador o a la zona (`isManageableDomainStatus`, en `registrarFor`/`dnsFor`, así ninguna página ni acción se lo puede saltar). `Expired` queda fuera a propósito: tras el borrado lo puede registrar otro cliente en la misma cuenta de DonDominio. Renovar no depende de esto.
2. **Solo el titular.** El panel no sabe aplicar los permisos de usuario de WHMCS 8, así que solo entra el usuario titular del cliente (`isOwner`). Los invitados siguen en el área de cliente de WHMCS.
3. **2FA de WHMCS.** La API no comprueba su código; con `twoFactorEnabled` hace falta el 2FA del panel. Si la cuenta local pasa a otro usuario de WHMCS, se quitan el 2FA y las sesiones del anterior.
4. **TOTP de un solo uso** con la tabla de límites (`totpReplay`, 1 uso por cuenta y código en 3 minutos): sin migración.
5. **Plesk:** sin usuario del sistema en el servicio no se gestiona la suscripción (no se puede casar solo por dominio).
6. **Web Cloud sensibles:** además de borrar, todo lo que da acceso (contraseñas de buzón, FTP y base de datos; altas FTP y de usuarios de base de datos; reenvío del correo).
7. **No cambia:** el alta sigue diciendo si el correo ya existe (WHMCS `AddClient` lo diría igual; límite de 5 por hora e IP). Pendiente de decidir: comprobar en cada petición que el usuario sigue siendo titular (coste: una llamada a WHMCS por petición) y si los alias de Plesk pueden ser cualquier dominio.

## 2026-12-19 · Revisión de UX y completitud (rama `feat/panel`)

1. **Número de pedido:** en todo el panel y en la compra se enseña el número de pedido de WHMCS (`ordernum`, el de sus correos), no el id interno que devuelve `AddOrder`; si `GetOrders` falla, la confirmación usa el id.
2. **Recuentos:** los números del Resumen cuentan lo mismo que la lista a la que llevan (todos los dominios, no solo los activos).
3. **Nada repetido:** las gestiones por ticket de un VPS o dedicado viven en su pestaña «Gestión»; el Resumen solo enlaza.
4. **Copia:** «correo» en las etiquetas, como en la web pública; «email» se mantiene en frases ya escritas.
