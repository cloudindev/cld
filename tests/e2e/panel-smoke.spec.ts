import { expect, test } from '@playwright/test';
import { UNIVERSES } from '../../components/panel/shell/nav-model';
import { DEMO, expectNoHorizontalScroll, login } from './helpers';

// Prueba de humo del panel con proveedores simulados: acceso de la demo, resumen, todas las rutas del menú,
// fichas propias y ajenas (propiedad), cabecera de la web con sesión, móvil a 390 px y cierre de sesión.

test('sin sesión /panel/ lleva al acceso y vuelve después', async ({ page }) => {
  await page.goto('/panel/facturas/');
  await expect(page).toHaveURL(/\/iniciar-sesion\/\?next=%2Fpanel%2Ffacturas%2F/);
  await page.getByLabel('Correo electrónico').fill(DEMO.email);
  await page.locator('input[name="password"]').fill(DEMO.password);
  await page.getByRole('button', { name: 'Iniciar sesión' }).click();
  await expect(page).toHaveURL(/\/panel\/facturas\/$/);
});

test('contraseña incorrecta: error genérico', async ({ page }) => {
  await page.goto('/iniciar-sesion/');
  await page.getByLabel('Correo electrónico').fill(DEMO.email);
  await page.locator('input[name="password"]').fill('incorrecta');
  await page.getByRole('button', { name: 'Iniciar sesión' }).click();
  await expect(page.locator('form p[role="alert"]')).toContainText('no son correctos');
});

test('resumen con datos de la demo', async ({ page }) => {
  await login(page);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Hola, Lucía');
  await expect(page.getByText('Modo demostración')).toBeVisible();
  await expect(page.getByRole('link', { name: /^Pendiente de pago/ })).toBeVisible();
  await expect(page.getByRole('region', { name: 'Facturas pendientes' }).getByRole('row')).not.toHaveCount(0);
  await expect(page.getByRole('navigation', { name: 'Secciones del panel' }).getByRole('link')).toHaveText(['Inicio', 'Bare Metal', 'Web Cloud', 'Dominios', 'Otros']);
  // Pedidos pendientes en lugar del saldo.
  await expect(page.getByRole('link', { name: /^Pedidos pendientes/ })).toContainText('1');
  await expect(page.getByText('Saldo a favor')).toHaveCount(0);
  // «Ayuda» abre la Academy en otra pestaña.
  const help = page.getByRole('link', { name: /^Ayuda/ });
  await expect(help).toHaveAttribute('href', '/academy/');
  await expect(help).toHaveAttribute('target', '_blank');
});

test('todas las rutas del menú responden 200 y marcan su universo', async ({ page }) => {
  await login(page);
  for (const u of UNIVERSES) {
    for (const item of u.items) {
      const r = await page.goto(item.href);
      expect(r?.status(), item.href).toBe(200);
      await expect(page.getByRole('navigation', { name: 'Secciones del panel' }).getByRole('link', { name: u.label })).toHaveAttribute('aria-current', 'page');
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    }
  }
  for (const extra of ['/panel/soporte/nuevo/', '/panel/confirmar/']) expect((await page.goto(extra))?.status(), extra).toBe(200);
});

test('fichas: las propias abren, las ajenas dan 404', async ({ page }) => {
  await login(page);
  const own = ['/panel/web-cloud/alojamientos/5101/', '/panel/web-cloud/correo/5103/', '/panel/bare-metal/vps/5201/', '/panel/bare-metal/dedicados/5203/', '/panel/otros/5301/', '/panel/dominios/panaderia-espiga-demo.es/', '/panel/soporte/701/'];
  for (const url of own) expect((await page.goto(url))?.status(), url).toBe(200);
  // 6101 (servicio), taller-otro-demo.es (dominio), 703 (ticket) son del otro cliente de la demo.
  const foreign = ['/panel/web-cloud/alojamientos/6101/', '/panel/dominios/taller-otro-demo.es/', '/panel/soporte/703/', '/panel/bare-metal/vps/abc/', '/panel/facturas/999999/'];
  // El panel transmite por partes (loading.tsx): cuando el guarda dice «no es tuyo» la respuesta ya salió con
  // 200, así que Next pinta el 404 del panel con noindex. Lo que importa: no se ve nada del recurso ajeno.
  for (const url of foreign) {
    const r = await page.goto(url);
    expect([200, 404], url).toContain(r?.status());
    await expect(page.getByText('No encontramos esta página')).toBeVisible();
    await expect(page.getByTestId('under-construction')).toHaveCount(0);
    await expect(page.locator('body')).not.toContainText('taller-otro-demo.es');
    await expect(page.locator('body')).not.toContainText('Ticket de otro cliente');
  }
});

test('la cabecera de la web muestra «Mi panel» con sesión', async ({ page }) => {
  await login(page);
  await page.goto('/');
  const account = page.getByTestId('site-account');
  await expect(account).toBeVisible();
  await account.click();
  await expect(page.getByRole('menuitem', { name: 'Ir al panel' })).toBeVisible();
});

test('móvil a 390 px: sin scroll horizontal y con menú en cajón', async ({ browser }) => {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  const page = await ctx.newPage();
  await login(page);
  await expectNoHorizontalScroll(page);
  await page.getByRole('button', { name: 'Abrir el menú' }).click();
  await page.getByRole('navigation', { name: 'Secciones del panel (móvil)' }).getByRole('link', { name: 'Dominios' }).click();
  await expect(page).toHaveURL(/\/panel\/dominios\/$/);
  await expectNoHorizontalScroll(page);
  await page.goto('/panel/facturas/');
  await expectNoHorizontalScroll(page);
  await ctx.close();
});

test('cerrar sesión', async ({ page }) => {
  await login(page);
  await page.getByTestId('account-menu').click();
  await page.getByRole('menuitem', { name: 'Cerrar sesión' }).click();
  await expect(page).toHaveURL(/\/iniciar-sesion\//);
  const r = await page.goto('/panel/');
  expect(page.url()).toContain('/iniciar-sesion/');
  expect(r?.status()).toBe(200);
  const s = await page.request.get('/api/sesion/');
  expect(await s.json()).toEqual({ authenticated: false });
});

test('cerrar sesión desde otra web no funciona (CSRF)', async ({ page }) => {
  await login(page);
  const r = await page.request.post('/api/auth/salir/', { headers: { origin: 'https://malo.example' }, maxRedirects: 0 });
  expect(r.status()).toBe(403);
  expect((await (await page.request.get('/api/sesion/')).json()).authenticated).toBe(true);
});

test('alta de cliente en la demo y entrada directa al panel', async ({ page }) => {
  const email = `alta-${Date.now()}@cloudin.test`;
  await page.goto('/registro/');
  await page.getByLabel('Nombre', { exact: true }).fill('Prueba');
  await page.getByLabel('Apellidos').fill('Alta Demo');
  await page.getByLabel('NIF, NIE o CIF').fill('12345678Z');
  await page.getByLabel('Correo electrónico').fill(email);
  await page.getByLabel('Teléfono').fill('600000000');
  await page.getByLabel('Dirección').fill('Calle de Prueba 1');
  await page.getByLabel('Código postal').fill('33001');
  await page.getByLabel('Población').fill('Oviedo');
  await page.getByLabel('Provincia').fill('Asturias');
  await page.locator('input[name="password"]').fill('ClaveSegura2026');
  await page.locator('input[name="acceptTerms"]').check();
  await page.getByRole('button', { name: 'Crear mi cuenta' }).click();
  await expect(page).toHaveURL(/\/panel\/$/);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Hola, Prueba');
});
