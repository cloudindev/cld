import { expect, test, type Page } from '@playwright/test';
import { DEMO, expectNoHorizontalScroll, login } from './helpers';

// Área «dominios» con proveedores simulados (cliente 9001 de la demo):
//  - panaderia-espiga-demo.es → DonDominio, NS de Cloudin (zona en Plesk)
//  - blog-espiga-demo.com → dinahosting · espiga-demo.net → descubierto en DonDominio
//  - espiga-demo.org → registrador desconocido y DNS de Cloudflare (solo lectura)
//  - taller-otro-demo.es → es del cliente 9002: nunca se ve.

const OWN = 'panaderia-espiga-demo.es';
const FOREIGN = 'taller-otro-demo.es';
const TABS = ['', 'dns/', 'zona/', 'dnssec/', 'redirecciones/', 'contactos/', 'seguridad/'];

async function confirmPassword(page: Page): Promise<void> {
  await page.waitForURL(/\/panel\/confirmar\//);
  await page.locator('input[name="password"]').fill(DEMO.password);
  await page.getByRole('button', { name: 'Confirmar' }).click();
}

test('lista: solo los dominios del cliente, con búsqueda', async ({ page }) => {
  await login(page, '/panel/dominios/');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Mis dominios');
  for (const d of [OWN, 'blog-espiga-demo.com', 'espiga-demo.net', 'espiga-demo.org', 'espiga-antigua-demo.es']) {
    await expect(page.getByRole('link', { name: d, exact: true })).toBeVisible();
  }
  await expect(page.locator('body')).not.toContainText(FOREIGN);
  await page.getByPlaceholder('Buscar dominio…').fill('blog');
  await page.getByPlaceholder('Buscar dominio…').press('Enter');
  await expect(page).toHaveURL(/q=blog/);
  await expect(page.getByRole('link', { name: 'blog-espiga-demo.com', exact: true })).toBeVisible();
  await expect(page.getByRole('link', { name: OWN, exact: true })).toHaveCount(0);
});

test('ficha: todas las pestañas responden; las de un dominio ajeno dan el 404 del panel', async ({ page }) => {
  await login(page, '/panel/dominios/');
  for (const tab of TABS) {
    const r = await page.goto(`/panel/dominios/${OWN}/${tab}`);
    expect(r?.status(), tab).toBe(200);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(OWN);
    await expect(page.getByRole('navigation', { name: 'Secciones del dominio' })).toBeVisible();
  }
  await page.goto(`/panel/dominios/${OWN}/`);
  await expect(page.getByTestId('days-left')).toHaveText(/\d+/);
  for (const tab of TABS) {
    const r = await page.goto(`/panel/dominios/${FOREIGN}/${tab}`);
    expect([200, 404], tab).toContain(r?.status());
    await expect(page.getByText('No encontramos esta página')).toBeVisible();
    await expect(page.locator('body')).not.toContainText('Servidores DNS propios');
    await expect(page.getByRole('heading', { level: 1, name: FOREIGN })).toHaveCount(0);
  }
});

test('zona DNS: añadir y borrar un registro', async ({ page }) => {
  await login(page, `/panel/dominios/${OWN}/zona/`);
  await expect(page.getByText('Servidores de Cloudin')).toBeVisible();
  const host = `e2e${Date.now() % 100_000}`;
  const form = page.getByTestId('add-record');
  await form.locator('select[name="type"]').selectOption('A');
  await form.locator('input[name="host"]').fill(host);
  await form.locator('input[name="value"]').fill('192.0.2.77');
  await form.getByRole('button', { name: 'Añadir registro' }).click();
  await expect(page.getByTestId('domain-flash')).toContainText('Registro A añadido');
  await expect(page.getByRole('row', { name: new RegExp(`A ${host} 192\\.0\\.2\\.77`) })).toBeVisible();

  // Un valor no válido no llega al proveedor y se explica junto al campo.
  await form.locator('input[name="value"]').fill('999.1.1.1');
  await form.getByRole('button', { name: 'Añadir registro' }).click();
  await expect(form.getByText('Escribe una IPv4 válida, por ejemplo 192.0.2.10.').first()).toBeVisible();

  page.once('dialog', d => d.accept());
  await page.getByTestId(`delete-A-${host}`).getByRole('button', { name: 'Borrar' }).click();
  await expect(page.getByRole('row', { name: new RegExp(`A ${host} `) })).toHaveCount(0);
});

test('código de transferencia: se enseña una vez y no queda en la página', async ({ page }) => {
  // Acabar de iniciar sesión cuenta como confirmación reciente (10 minutos); pasado ese tiempo la acción
  // devuelve «reauth» y el formulario lleva a /panel/confirmar/ (probado en server/dominios/mutations.test.ts).
  await login(page, `/panel/dominios/${OWN}/seguridad/`);
  await page.getByRole('button', { name: 'Ver el código de transferencia' }).click();
  await expect(page.getByTestId('authcode-value')).toHaveText(/^DEMO-/);
  await page.reload();
  await expect(page.getByTestId('authcode-value')).toHaveCount(0);
});

test('servidores DNS: cambiar (tras confirmar) y volver a los de Cloudin', async ({ page }) => {
  await login(page, `/panel/dominios/${OWN}/dns/`);
  // Una confirmación reciente evita volver a pedirla en esta prueba.
  await page.goto(`/panel/confirmar/?next=${encodeURIComponent(`/panel/dominios/${OWN}/dns/`)}`);
  await confirmPassword(page);
  await page.waitForURL(/\/dns\/$/);
  const form = page.getByTestId('nameservers-form');
  await form.getByRole('textbox', { name: 'Servidor DNS 1', exact: true }).fill('ns1.example.net');
  await form.getByRole('textbox', { name: 'Servidor DNS 2', exact: true }).fill('ns2.example.net');
  page.once('dialog', d => d.accept());
  await form.getByRole('button', { name: 'Guardar servidores DNS' }).click();
  await expect(page.getByTestId('domain-flash')).toContainText('Servidores DNS actualizados');
  await expect(page.getByRole('textbox', { name: 'Servidor DNS 1', exact: true })).toHaveValue('ns1.example.net');
  await page.getByRole('button', { name: 'Usar los de Cloudin' }).click();
  page.once('dialog', d => d.accept());
  await page.getByRole('button', { name: 'Guardar servidores DNS' }).click();
  await expect(page.getByTestId('domain-flash')).toContainText('Servidores DNS actualizados');
  await expect(page.getByRole('textbox', { name: 'Servidor DNS 1', exact: true })).toHaveValue('ns1.cloudinhosting.com');
});

test('registrador desconocido y DNS externo: explicación y ticket, sin botones falsos', async ({ page }) => {
  await login(page, '/panel/dominios/espiga-demo.org/seguridad/');
  await expect(page.getByText('Registrador no conectado al panel')).toBeVisible();
  await expect(page.getByRole('link', { name: 'Abrir ticket' }).first()).toHaveAttribute('href', /\/panel\/soporte\/nuevo\/\?dominio=8104/);
  await expect(page.getByRole('button', { name: 'Ver el código de transferencia' })).toHaveCount(0);
  await page.goto('/panel/dominios/espiga-demo.org/zona/');
  await expect(page.getByText('DNS externo: solo lectura')).toBeVisible();
  await expect(page.getByTestId('add-record')).toHaveCount(0);
  await page.goto('/panel/dominios/blog-espiga-demo.com/dnssec/');
  await expect(page.getByText('DNSSEC no está disponible para este dominio desde el panel')).toBeVisible();
});

test('registrar y transferir llevan a la compra con el dominio elegido', async ({ page }) => {
  await login(page, '/panel/dominios/registrar/');
  await page.getByPlaceholder('tunegocio.es').fill('mi-pan-nuevo');
  await page.getByRole('button', { name: 'Buscar' }).click();
  const es = page.getByTestId('offer-mi-pan-nuevo.es');
  await expect(es).toContainText('Disponible');
  await expect(es).toContainText('9,95');
  await expect(es.getByRole('link', { name: 'Registrar' })).toHaveAttribute('href', '/comprar/?dominio=mi-pan-nuevo.es&tipo=registro');

  await page.goto(`/panel/dominios/registrar/?q=${OWN}`);
  await expect(page.getByTestId(`offer-${OWN}`)).toContainText('Ya está registrado');

  await page.goto('/panel/dominios/transferir/?dominio=mi-web-de-fuera.com');
  await expect(page.getByTestId('transfer-result')).toHaveAttribute('data-status', 'ok');
  await expect(page.getByRole('link', { name: /Transferir por/ })).toHaveAttribute('href', '/comprar/?dominio=mi-web-de-fuera.com&tipo=transferencia');
  await page.goto('/panel/dominios/transferir/?dominio=ocupado-bloqueado.com');
  await expect(page.getByTestId('transfer-result')).toHaveAttribute('data-status', 'blocked');
});

test('móvil a 390 px: lista y zona sin scroll horizontal', async ({ browser }) => {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  const page = await ctx.newPage();
  await login(page, '/panel/dominios/');
  await expectNoHorizontalScroll(page);
  for (const tab of ['', 'zona/', 'dns/', 'contactos/', 'seguridad/']) {
    await page.goto(`/panel/dominios/${OWN}/${tab}`);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(OWN);
    await expectNoHorizontalScroll(page);
  }
  await page.goto('/panel/dominios/registrar/?q=mi-pan-nuevo');
  await expectNoHorizontalScroll(page);
  await ctx.close();
});
