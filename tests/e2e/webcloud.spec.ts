import { expect, test, type Page } from '@playwright/test';
import { DEMO, expectNoHorizontalScroll, login } from './helpers';

// Web Cloud con proveedores simulados: lista, ficha con pestañas, buzones (alta, alias, borrado con
// confirmación de identidad), bases de datos, PHP, plan de correo, propiedad (lo de 9002 no se ve) y móvil.

const OWN = '/panel/web-cloud/alojamientos/5101/';
const DOMAIN = 'panaderia-espiga-demo.es';
// Las acciones pueden tardar la primera vez en `next dev` (compilación): margen amplio para su respuesta.
const ACTION = { timeout: 30_000 };
const TABS = ['', 'correo/', 'ftp/', 'bases-de-datos/', 'dominios/', 'apps/', 'copias/', 'servidor/', 'seguridad/', 'consumo/'];

async function expectPanel404(page: Page) {
  await expect(page.getByText('No encontramos esta página')).toBeVisible();
  await expect(page.locator('body')).not.toContainText('taller-otro-demo.es');
}

test('lista de alojamientos: solo los del cliente', async ({ page }) => {
  await login(page, '/panel/web-cloud/alojamientos/');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Alojamientos');
  const table = page.getByRole('table', { name: 'Alojamientos' });
  await expect(table.getByRole('link', { name: DOMAIN, exact: true })).toBeVisible();
  await expect(table.getByRole('link', { name: 'blog-espiga-demo.com', exact: true })).toBeVisible();
  await expect(page.locator('body')).not.toContainText('taller-otro-demo.es');
  await expect(page.getByTestId('under-construction')).toHaveCount(0);
});

test('ficha: todas las pestañas cargan con datos y sin «en construcción»', async ({ page }) => {
  await login(page, OWN);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(DOMAIN);
  const tabs = page.getByRole('navigation', { name: 'Secciones del alojamiento' });
  await expect(tabs.getByRole('link')).toHaveText(['Resumen', 'Correo', 'FTP', 'Bases de datos', 'Dominios', 'Apps', 'Copias', 'Servidor', 'Seguridad', 'Consumo']);
  for (const tab of TABS) {
    const r = await page.goto(`${OWN}${tab}`);
    expect(r?.status(), tab).toBe(200);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(DOMAIN);
    await expect(page.getByText('No hemos podido cargar esta información')).toHaveCount(0);
    await expect(page.getByText('Todavía no disponible desde el panel')).toHaveCount(0);
  }
  await page.goto(`${OWN}correo/`);
  await expect(page.getByRole('table', { name: 'Buzones de correo' }).getByRole('link', { name: `info@${DOMAIN}` }).first()).toBeVisible();
  await page.goto(`${OWN}apps/`);
  await expect(page.getByRole('table', { name: 'Instalaciones de WordPress' })).toContainText('6.6.2');
  await page.goto(`${OWN}copias/`);
  await expect(page.getByRole('table', { name: 'Copias de seguridad' }).getByRole('link', { name: 'Pedir restauración' }).first()).toHaveAttribute('href', /\/panel\/soporte\/nuevo\/\?servicio=5101/);
  await page.goto(`${OWN}servidor/`);
  await expect(page.getByRole('link', { name: 'Pedirlo por ticket' }).first()).toHaveAttribute('href', /servicio=5101/);
});

test('buzones: crear, alias y borrar (con confirmación en dos pasos)', async ({ page }) => {
  await login(page, `${OWN}correo/`);
  const local = `e2e${Date.now().toString(36)}`;
  const address = `${local}@${DOMAIN}`;
  const create = page.getByTestId('create-mailbox');
  await create.getByLabel('Dirección').fill(local);
  await create.locator('input[name="password"]').fill('corta');
  await create.getByRole('button', { name: 'Crear buzón' }).click();
  await expect(create.getByText('La contraseña necesita al menos 10 caracteres.')).toBeVisible(ACTION);
  await create.locator('input[name="password"]').fill('Clave-Segura-2026');
  await create.getByRole('button', { name: 'Crear buzón' }).click();
  await expect(page.getByTestId('webcloud-flash')).toContainText(`Buzón ${address} creado.`, ACTION);
  await page.getByRole('link', { name: address, exact: true }).first().click();
  await expect(page).toHaveURL(new RegExp(`/correo/buzon/\\?direccion=${local}%40`));

  const aliases = page.getByRole('form', { name: 'Alias del buzón' });
  await aliases.getByLabel('Otras direcciones que llegan a este buzón').fill('e2e-alias');
  await aliases.getByRole('button', { name: 'Guardar alias' }).click();
  await expect(page.getByTestId('webcloud-flash')).toContainText('Alias guardados.', ACTION);

  // Borrar es sensible: al acabar de entrar la identidad está confirmada (10 min); si no, pediría
  // /panel/confirmar/ (lo prueba server/webcloud/actions.test.ts).
  const del = page.getByTestId('delete-mailbox');
  await del.getByRole('button', { name: 'Borrar buzón' }).click();
  await expect(del.getByText(`¿Borrar ${address} y todos sus mensajes?`, { exact: false })).toBeVisible();
  await del.getByRole('button', { name: 'Cancelar' }).click();
  await del.getByRole('button', { name: 'Borrar buzón' }).click();
  await del.getByRole('button', { name: 'Sí, borrar el buzón' }).click();
  await expect(page).toHaveURL(/\/5101\/correo\/$/, ACTION);
  await expect(page.getByTestId('webcloud-flash')).toContainText(`Buzón ${address} borrado.`);
  await expect(page.getByRole('link', { name: address, exact: true })).toHaveCount(0);
});

test('bases de datos y PHP', async ({ page }) => {
  await login(page, `${OWN}bases-de-datos/`);
  const name = `e2e_${Date.now().toString(36)}`;
  const create = page.getByTestId('create-database');
  await create.getByLabel('Nombre').fill(name);
  await create.getByRole('button', { name: 'Crear' }).click();
  await expect(page.getByTestId('webcloud-flash')).toContainText(`Base de datos ${name} creada.`, ACTION);
  await expect(page.getByRole('table', { name: 'Bases de datos', exact: true })).toContainText(name);
  await create.getByLabel('Nombre').fill('1mal');
  await create.getByRole('button', { name: 'Crear' }).click();
  await expect(create.getByText('empieza por una letra', { exact: false })).toBeVisible(ACTION);

  await page.goto(`${OWN}servidor/`);
  const php = page.getByTestId('php-settings');
  await php.getByLabel('Versión de PHP').selectOption('8.3');
  await php.getByRole('button', { name: 'Guardar ajustes de PHP' }).click();
  await expect(page.getByTestId('webcloud-flash')).toContainText('Ajustes de PHP guardados.', ACTION);
  await expect(page.getByTestId('php-settings').getByLabel('Versión de PHP')).toHaveValue('8.3');
  await page.goto(OWN);
  await expect(page.getByRole('region', { name: 'Tu plan' })).toContainText('8.3');
  // Se deja como estaba para no influir en otras pruebas.
  await page.goto(`${OWN}servidor/`);
  await page.getByTestId('php-settings').getByLabel('Versión de PHP').selectOption('8.2');
  await page.getByTestId('php-settings').getByRole('button', { name: 'Guardar ajustes de PHP' }).click();
  await expect(page.getByTestId('webcloud-flash')).toContainText('Ajustes de PHP guardados.', ACTION);
});

test('plan de correo: lista, ficha y redirección desde Alojamientos', async ({ page }) => {
  await login(page, '/panel/web-cloud/correo/');
  await expect(page.getByRole('table', { name: 'Planes de correo' }).getByRole('link', { name: 'espiga-demo.net', exact: true })).toBeVisible();
  await page.goto('/panel/web-cloud/correo/5103/');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('espiga-demo.net');
  await expect(page.getByRole('table', { name: 'Buzones de correo' })).toContainText('lucia@espiga-demo.net');
  await page.goto('/panel/web-cloud/alojamientos/5103/');
  await expect(page).toHaveURL(/\/panel\/web-cloud\/correo\/5103\/$/);
});

test('propiedad: el alojamiento, el correo y los buzones de otro cliente dan 404', async ({ page }) => {
  await login(page, '/panel/web-cloud/alojamientos/');
  for (const url of ['/panel/web-cloud/alojamientos/6101/', '/panel/web-cloud/alojamientos/6101/correo/', '/panel/web-cloud/alojamientos/6101/bases-de-datos/', '/panel/web-cloud/correo/6101/', '/panel/web-cloud/alojamientos/5201/', '/panel/web-cloud/alojamientos/abc/', `${OWN}correo/buzon/?direccion=info%40taller-otro-demo.es`, `${OWN}correo/buzon/?direccion=..%2F..%2Fetc`, '/panel/web-cloud/correo/5103/buzon/?direccion=info%40panaderia-espiga-demo.es']) {
    const r = await page.goto(url);
    expect([200, 404], url).toContain(r?.status());
    await expectPanel404(page);
  }
});

test('el otro cliente de la demo no ve los alojamientos de la demo', async ({ page }) => {
  await login(page, '/panel/web-cloud/alojamientos/', { email: 'otro@cloudin.test', password: DEMO.password });
  await expect(page.getByRole('table', { name: 'Alojamientos' }).getByRole('link', { name: 'taller-otro-demo.es', exact: true })).toBeVisible();
  await expect(page.locator('body')).not.toContainText(DOMAIN);
  await page.goto(`${OWN}correo/`);
  await expect(page.getByText('No encontramos esta página')).toBeVisible();
  await expect(page.locator('body')).not.toContainText(`info@${DOMAIN}`);
});

test('móvil a 390 px: sin scroll horizontal en la lista y en las pestañas', async ({ browser }) => {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  const page = await ctx.newPage();
  await login(page, '/panel/web-cloud/alojamientos/');
  await expectNoHorizontalScroll(page);
  for (const tab of TABS) {
    await page.goto(`${OWN}${tab}`);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(DOMAIN);
    await expectNoHorizontalScroll(page);
  }
  await page.goto(`${OWN}correo/buzon/?direccion=info%40${DOMAIN}`);
  await expectNoHorizontalScroll(page);
  await page.goto('/panel/web-cloud/correo/');
  await expectNoHorizontalScroll(page);
  await ctx.close();
});
