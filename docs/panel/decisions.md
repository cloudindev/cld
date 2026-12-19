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
