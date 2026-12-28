import { expect, test, type Page } from '@playwright/test';
import { DEMO, expectNoHorizontalScroll } from './helpers';

// Proceso de compra (/comprar/) con proveedores simulados: «Contratar» de la web, búsqueda de dominios,
// configuración, cuenta (entrar y crear), revisión con IVA, pedido (AddOrder), pago con la tarjeta de prueba,
// confirmación y propiedad (otro cliente no ve el carrito ni el pedido). Área «compra», NOTAS.md, punto «Compra en la web».

const OTHER = { email: 'otro@cloudin.test', password: DEMO.password };
const unique = (prefix: string) => `${prefix}-${Date.now().toString(36)}${Math.floor(Math.random() * 1e4)}`;

async function addHosting(page: Page, pid = 298, cycle = 'annually') {
  await page.goto(`/comprar/?pid=${pid}&billingcycle=${cycle}`);
  await page.getByRole('button', { name: 'Añadir y continuar' }).click();
  await page.waitForURL('**/comprar/configurar/');
}

async function chooseNewDomain(page: Page, domain: string) {
  await page.getByLabel('Dominio que quieres registrar').fill(domain);
  await page.getByRole('button', { name: 'Comprobar y añadir' }).click();
  await expect(page.getByTestId('domain-chosen')).toContainText(domain);
}

async function loginInCheckout(page: Page, creds = DEMO) {
  await page.getByLabel('Correo electrónico').first().fill(creds.email);
  await page.locator('#login-password').fill(creds.password);
  await page.getByRole('button', { name: 'Entrar y continuar' }).click();
  await page.waitForURL('**/comprar/revision/');
}

async function confirmOrder(page: Page, method: 'Tarjeta' | 'Transferencia' | 'Domiciliación SEPA') {
  await page.getByRole('radio', { name: new RegExp(method) }).check();
  await page.getByRole('checkbox', { name: /aviso legal y las condiciones/ }).check();
  await page.getByRole('checkbox', { name: /empiece ya/ }).check();
  await page.getByRole('button', { name: /^Confirmar pedido/ }).click();
}

test('la web manda a la compra: «Contratar» de la home y buscador de dominios', async ({ page }) => {
  await page.goto('/');
  const contratar = page.locator('a[href^="/comprar/?pid="]').first();
  await expect(contratar).toBeVisible();
  expect(await contratar.getAttribute('href')).toMatch(/^\/comprar\/\?pid=\d+&billingcycle=(monthly|annually)$/);
  // El buscador del hero («Ponle nombre a tu idea») también va a la compra, en la misma pestaña.
  const search = page.locator('form[action="/comprar/buscar/"]').first();
  await expect(search).not.toHaveAttribute('target', /./);
  await search.locator('input[name="query"]').fill('espiga-busqueda-demo');
  await search.locator('[type="submit"]').click();
  await page.waitForURL('**/comprar/dominio/');
  const results = page.getByTestId('domain-results');
  await expect(results).toContainText('espiga-busqueda-demo.es');
  await expect(results.getByText('Libre').first()).toBeVisible();
  // El nombre buscado no viaja en la URL (cookie corta).
  expect(page.url()).not.toContain('espiga-busqueda-demo');
  // Los planes de /hosting-web/ (Correo, S, M y L de WHMCS) también van a la compra.
  await page.goto('/hosting-web/');
  await expect(page.locator('a[href^="/comprar/?pid=298"]').first()).toBeVisible();
});

test('dominio ocupado: no se registra, se ofrece transferir', async ({ page }) => {
  await page.goto('/comprar/dominio/?q=ocupado-demo.es');
  const row = page.getByTestId('domain-results').locator('li').first();
  await expect(row).toContainText('ocupado-demo.es');
  await expect(row).toContainText('Ocupado');
  await expect(row.getByRole('link', { name: /Transfiérelo/ })).toBeVisible();
  await page.goto('/comprar/dominio/?tipo=transferir&q=ocupado-demo.es');
  await page.getByRole('button', { name: 'Transferir ocupado-demo.es' }).click();
  await expect(page.getByTestId('cart-summary')).toContainText('Transferencia de ocupado-demo.es');
});

test('compra completa: hosting + dominio nuevo, entrar, transferencia bancaria y confirmación', async ({ page }) => {
  const domain = `${unique('espiga-e2e')}.es`;
  await addHosting(page, 299, 'annually');
  await expect(page.getByText('Elige el dominio de Plan M.').first()).toBeVisible();
  await expect(page.getByRole('button', { name: 'Continuar' })).toBeDisabled();
  await chooseNewDomain(page, domain);
  const summary = page.getByTestId('cart-summary');
  await expect(summary).toContainText('Plan M');
  await expect(summary).toContainText(`Registro de ${domain}`);
  // Extra: securización WordPress, con el dominio del alojamiento.
  await page.getByRole('button', { name: /^Añadir Securización/ }).click();
  await expect(summary).toContainText('Securización');
  await page.getByRole('button', { name: /^Quitar Securización/ }).first().click();
  await expect(summary).not.toContainText('Securización');

  await page.getByRole('button', { name: 'Continuar' }).click();
  await page.waitForURL('**/comprar/cuenta/');
  await loginInCheckout(page);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Revisión y pago');
  await expect(page.getByTestId('cart-total')).toBeVisible();
  await expect(page.getByText('IVA (21 %)')).toBeVisible();

  // Sin aceptar las condiciones no se pide nada.
  await page.getByRole('radio', { name: /Transferencia/ }).check();
  await page.getByRole('button', { name: /^Confirmar pedido/ }).click();
  await expect(page.getByText('Tienes que aceptar las condiciones para hacer el pedido')).toBeVisible();

  await confirmOrder(page, 'Transferencia');
  await page.waitForURL('**/comprar/confirmacion/');
  await expect(page.getByTestId('order-confirmed')).toContainText('¡Pedido recibido!');
  await expect(page.getByTestId('payment-status')).toHaveText('Pendiente de pago');
  await expect(page.getByTestId('how-to-pay')).toContainText('transferencia');
  // El carrito ya no está abierto: volver a la revisión no repite el pedido (puede retomarse otro carrito
  // abierto de la cuenta, pero no este).
  await page.goto('/comprar/revision/');
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await expect(page.locator('main')).not.toContainText(`Registro de ${domain}`);
});

test('pago con la tarjeta de prueba (pasarela simulada) y otro cliente no ve el pedido', async ({ page, context }) => {
  test.setTimeout(120_000);
  // Con sesión: del producto a la revisión sin pasar por «Tu cuenta».
  await page.goto('/iniciar-sesion/?next=%2Fcomprar%2F');
  await page.getByLabel('Correo electrónico').fill(DEMO.email);
  await page.locator('input[name="password"]').fill(DEMO.password);
  await page.getByRole('button', { name: 'Iniciar sesión' }).click();
  await page.waitForURL('**/comprar/');
  await addHosting(page, 301, 'monthly');   // VPS S: sin dominio, se paga al mes
  await page.getByRole('button', { name: 'Continuar' }).click();
  await page.waitForURL('**/comprar/revision/');
  await confirmOrder(page, 'Tarjeta');
  await page.waitForURL('**/comprar/pago/');
  await expect(page.getByText('Modo demostración')).toBeVisible();
  await page.getByRole('button', { name: /con la tarjeta de prueba/ }).click();
  await page.waitForURL('**/comprar/confirmacion/');
  await expect(page.getByTestId('payment-status')).toHaveText('Pagado');
  const orderText = (await page.getByTestId('order-confirmed').textContent()) ?? '';
  const orderNumber = /n\.º (\d+)/.exec(orderText)?.[1];
  expect(orderNumber).toBeTruthy();

  // Misma máquina, otra persona: se cierra la sesión (la cookie del carrito sigue) y entra el cliente 9002.
  await context.clearCookies({ name: 'cld_session' });
  await page.goto('/iniciar-sesion/?next=%2Fcomprar%2Fconfirmacion%2F');
  await page.getByLabel('Correo electrónico').fill(OTHER.email);
  await page.locator('input[name="password"]').fill(OTHER.password);
  await page.getByRole('button', { name: 'Iniciar sesión' }).click();
  await page.waitForURL('**/comprar/confirmacion/');
  await expect(page.getByTestId('no-order')).toBeVisible();
  await expect(page.locator('body')).not.toContainText(`n.º ${orderNumber}`);
  await page.goto('/comprar/pago/');
  await page.waitForURL('**/comprar/confirmacion/');
  await expect(page.getByTestId('no-order')).toBeVisible();
});

test('otro cliente no ve ni usa el carrito abierto de una cuenta', async ({ page, context }) => {
  const domain = `${unique('carrito-ajeno')}.es`;
  await addHosting(page, 298, 'monthly');   // el hosting web solo se contrata al año: el enlace mensual queda en anual
  await chooseNewDomain(page, domain);
  await page.getByRole('button', { name: 'Continuar' }).click();
  await page.waitForURL('**/comprar/cuenta/');
  await loginInCheckout(page);
  // El carrito queda unido a la cuenta 9001 al pedir; aquí todavía no se ha pedido: se une al cambiarlo.
  await page.goto('/comprar/configurar/');
  const periods = page.getByRole('combobox', { name: 'Periodo de pago' });
  await expect(periods.first().locator('option')).toHaveText([/^Anual/]);
  await addHosting(page, 301, 'annually');
  await periods.last().selectOption('monthly');
  await expect(page.getByTestId('cart-summary')).toContainText('Mensual');

  await context.clearCookies({ name: 'cld_session' });
  // Sin sesión, la cookie del carrito ya no da acceso a un carrito con dueño.
  await page.goto('/comprar/configurar/');
  await expect(page.getByTestId('empty-cart')).toBeVisible();
  await expect(page.locator('body')).not.toContainText(domain);
  // Y con la sesión de otro cliente, tampoco.
  await page.goto('/iniciar-sesion/?next=%2Fcomprar%2Fconfigurar%2F');
  await page.getByLabel('Correo electrónico').fill(OTHER.email);
  await page.locator('input[name="password"]').fill(OTHER.password);
  await page.getByRole('button', { name: 'Iniciar sesión' }).click();
  await page.waitForURL('**/comprar/configurar/');
  await expect(page.getByTestId('empty-cart')).toBeVisible();
  await expect(page.locator('body')).not.toContainText(domain);
});

test('alta de cliente en la compra (AddClient simulado) y validación del NIF', async ({ page }) => {
  await page.goto('/comprar/dominio/?q=alta-compra-demo');
  await page.getByRole('button', { name: /^Añadir alta-compra-demo\./ }).first().click();
  await expect(page.getByTestId('cart-summary')).toContainText('Registro de alta-compra-demo');
  await page.goto('/comprar/cuenta/');
  const form = page.getByRole('form', { name: 'Crear tu cuenta' });
  const email = `${unique('alta-compra')}@cloudin.test`;
  await form.getByLabel('Nombre', { exact: true }).fill('Prueba');
  await form.getByLabel('Apellidos').fill('Compra Demo');
  await form.getByLabel('NIF, NIE, CIF o NIF-IVA').fill('12345678A');
  await form.getByLabel('Correo electrónico').fill(email);
  await form.getByLabel('Teléfono').fill('600123123');
  await form.getByLabel('Dirección').fill('Calle Inventada 1');
  await form.getByLabel('Código postal').fill('33001');
  await form.getByLabel('Población').fill('Oviedo');
  await form.getByLabel('Provincia').fill('Asturias');
  await form.getByLabel(/^Contraseña/).fill('Compra-Demo-2026');
  await form.getByRole('checkbox', { name: /aviso legal/ }).check();
  await form.getByRole('button', { name: 'Crear mi cuenta y continuar' }).click();
  await expect(form.getByText('El NIF, NIE o CIF no es válido')).toBeVisible();
  await form.getByLabel('NIF, NIE, CIF o NIF-IVA').fill('12345678Z');
  await form.getByLabel(/^Contraseña/).fill('Compra-Demo-2026');
  await form.getByRole('checkbox', { name: /aviso legal/ }).check();
  await form.getByRole('button', { name: 'Crear mi cuenta y continuar' }).click();
  await page.waitForURL('**/comprar/revision/');
  await expect(page.getByText('Prueba Compra Demo')).toBeVisible();
});

test('móvil a 390 px sin scroll horizontal', async ({ browser }) => {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  for (const url of ['/comprar/', '/comprar/?pid=2', '/comprar/dominio/?q=espiga-movil-demo', '/comprar/cuenta/']) {
    await page.goto(url);
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    await expectNoHorizontalScroll(page);
  }
  await page.goto('/comprar/?pid=2');
  await page.getByRole('button', { name: 'Añadir y continuar' }).click();
  await page.waitForURL('**/comprar/configurar/');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Configura tu pedido');
  await expectNoHorizontalScroll(page);
  await page.close();
});

test('desde la home: buscar, añadir dos dominios, alojamiento para uno y seguir', async ({ page }) => {
  const name = unique('espiga-home');
  await page.goto('/');
  const search = page.locator('form[action="/comprar/buscar/"]').first();
  await search.locator('input[name="query"]').fill(name);
  await search.locator('[type="submit"]').click();
  await page.waitForURL('**/comprar/dominio/');
  const results = page.getByTestId('domain-results');
  // Todo en la web: cabecera del sitio y resultados con varias extensiones.
  await expect(page.locator('header').first()).toBeVisible();
  await expect(results.locator('li')).not.toHaveCount(0);
  const rows = results.locator('li').filter({ hasText: 'Libre' });
  const first = (await rows.nth(0).locator('span').first().innerText()).split(/\s/)[0]!;
  const second = (await rows.nth(1).locator('span').first().innerText()).split(/\s/)[0]!;
  await rows.nth(0).getByRole('button', { name: /Añadir/ }).click();
  await expect(page.getByTestId('cart-summary')).toContainText(first);
  await page.getByTestId('domain-results').locator('li').filter({ hasText: second }).getByRole('button', { name: /Añadir/ }).click();
  await expect(page.getByTestId('cart-summary')).toContainText(second);
  // Continuar → «¿Quieres alojamiento?» con un plan para el primer dominio.
  await page.getByRole('link', { name: 'Continuar' }).click();
  await page.waitForURL('**/comprar/alojamiento/');
  await expect(page.getByRole('heading', { name: '¿Quieres alojamiento para tu web?' })).toBeVisible();
  await page.getByTestId('hosting-offer').getByRole('button', { name: new RegExp(`para ${first.replace(/\./g, '\\.')}`) }).first().click();
  await page.waitForURL('**/comprar/configurar/');
  const summary = page.getByTestId('cart-summary');
  await expect(summary).toContainText(`Registro de ${first}`);
  await expect(summary).toContainText(`Registro de ${second}`);
  await expect(page.getByTestId('domain-chosen').first()).toContainText(first);
  // Se puede seguir: a la cuenta (sin sesión).
  await page.getByRole('button', { name: 'Continuar' }).click();
  await page.waitForURL('**/comprar/cuenta/');
});

test('solo dominio: «No, solo el dominio» lleva a la configuración sin alojamiento', async ({ page }) => {
  await page.goto(`/comprar/dominio/?q=${unique('espiga-solo')}.es`);
  await page.getByTestId('domain-results').locator('li').first().getByRole('button', { name: /Añadir/ }).click();
  await page.getByRole('link', { name: 'Continuar' }).click();
  await page.waitForURL('**/comprar/alojamiento/');
  await page.getByTestId('skip-hosting').click();
  await page.waitForURL('**/comprar/configurar/');
  await expect(page.getByTestId('cart-line')).toHaveCount(1);
  await expectNoHorizontalScroll(page);
});
