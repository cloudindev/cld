import { expect as baseExpect, test, type Page } from '@playwright/test';
import { authenticator } from 'otplib';
import { DEMO, expectNoHorizontalScroll, login } from './helpers';

// Área «cuenta» con proveedores simulados: facturas (lista, filtros, detalle, PDF, pagar), pedidos, saldo,
// formas de pago, mi cuenta (datos + VIES, contactos, seguridad y 2FA) y que un cliente no ve ni toca lo
// de otro (cliente 9002 de la demo).
//
// Los pagos cambian el estado del simulado (en memoria): en un servidor recién arrancado hay dos facturas
// pendientes y la prueba paga UNA (la otra la necesita el Resumen de panel-smoke). Si ya no quedan, esa
// prueba se salta (reinicia el servidor).

const OTHER = { email: 'otro@cloudin.test', password: DEMO.password };

// Cada acción escribe auditoría y límites de uso en Supabase y revalida la página: con la máquina cargada
// tarda más que el margen por defecto de Playwright (5 s).
const expect = baseExpect.configure({ timeout: 25_000 });
test.describe.configure({ mode: 'serial', timeout: 240_000 });

async function firstInvoiceHref(page: Page, filter = ''): Promise<string | null> {
  await page.goto(`/panel/facturas/${filter}`);
  const link = page.getByRole('table', { name: 'Facturas' }).getByRole('link').first();
  return (await link.count()) ? link.getAttribute('href') : null;
}

test('facturas: lista, filtros, detalle y PDF', async ({ page }) => {
  await login(page, '/panel/facturas/');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Facturas');
  await expect(page.getByRole('link', { name: /^Pendiente de pago/ })).toBeVisible();
  const table = page.getByRole('table', { name: 'Facturas' });
  await expect(table.getByRole('row')).not.toHaveCount(0);

  await page.getByRole('navigation', { name: 'Filtrar por estado' }).getByRole('link', { name: /Pagadas/ }).click();
  await expect(page).toHaveURL(/estado=pagadas/);
  await expect(table.getByText('Pendiente de pago')).toHaveCount(0);
  await expect(table.getByText('Pagada').first()).toBeVisible();

  const href = await table.getByRole('link').first().getAttribute('href');
  await page.goto(href!);
  await expect(page.getByRole('heading', { name: 'Conceptos' })).toBeVisible();
  await expect(page.getByText('Factura pagada')).toBeVisible();

  const pdf = await page.request.get(`${href}pdf/`);
  expect(pdf.status()).toBe(200);
  expect(pdf.headers()['content-type']).toContain('text/html');
  const html = await pdf.text();
  expect(html).toContain('Cloudin Hosting S.L.');
  expect(html).toContain('Imprimir o guardar en PDF');
});

test('facturas: otro cliente no ve ni descarga la factura ajena', async ({ browser }) => {
  const otherCtx = await browser.newContext();
  const other = await otherCtx.newPage();
  await login(other, '/panel/facturas/', OTHER);
  const foreign = await firstInvoiceHref(other);
  expect(foreign).toMatch(/^\/panel\/facturas\/\d+\/$/);
  await otherCtx.close();

  const ctx = await browser.newContext();
  const page = await ctx.newPage();
  await login(page, '/panel/facturas/');
  await page.goto(foreign!);
  await expect(page.getByText('No encontramos esta página')).toBeVisible();
  await expect(page.locator('body')).not.toContainText('taller-otro-demo.es');
  const pdf = await page.request.get(`${foreign}pdf/`);
  expect(pdf.status()).toBe(404);
  // El último recurso (WHMCS) también pasa por el guarda y por el control de origen.
  const sso = await page.request.post(`${foreign}whmcs/`, { headers: { origin: 'https://malo.example' }, maxRedirects: 0 });
  expect(sso.status()).toBe(403);
  await ctx.close();
});

test('pagar: saldo a favor y tarjeta (simulada); la tarjeta guardada se ofrece', async ({ page }) => {
  await login(page, '/panel/facturas/');
  const first = await firstInvoiceHref(page, '?estado=pendientes');
  const pending = await page.getByRole('table', { name: 'Facturas' }).getByRole('row').count() - 1;
  test.skip(!first || pending < 2, 'Quedan menos de dos facturas pendientes en el simulado: reinicia el servidor.');
  await page.goto(first!);
  const pay = page.getByRole('region', { name: /^Pagar / });
  await expect(pay).toBeVisible();
  await expect(pay.getByTestId('bank-transfer')).toContainText('Concepto');

  // 1) Saldo a favor (15 € en la demo), si queda.
  const applyCredit = pay.getByRole('button', { name: 'Aplicar saldo' });
  if (await applyCredit.count()) {
    await applyCredit.click();
    // Tras un pago la factura se recarga entera y el resultado sale como aviso.
    await expect(page.getByTestId('flash')).toContainText(/Aplicados .* de tu saldo/);
  }

  // 2) Tarjeta nueva: en el simulado no se carga Stripe; la tarjeta de prueba se confirma sola.
  if (await page.getByRole('region', { name: /^Pagar / }).count()) {
    await page.getByRole('button', { name: 'Pagar con tarjeta' }).click();
    await expect(page.getByTestId('mock-card')).toBeVisible();
    await page.getByTestId('mock-card').locator('..').getByRole('button', { name: /^Pagar \d/ }).click();
    await expect(page.getByTestId('flash')).toContainText(/Pago de .* recibido/);
    await expect(page.getByText('Factura pagada')).toBeVisible();
    await expect(page.getByTestId('invoice-balance')).toContainText('0,00');
  }

  // 3) La siguiente pendiente NO se paga (el Resumen de la demo necesita alguna): solo se comprueba que ofrece
  //    la tarjeta guardada y la tarjeta nueva, y se cancela. El cobro con la guardada lo prueba Vitest.
  const second = await firstInvoiceHref(page, '?estado=pendientes');
  if (second) {
    await page.goto(second);
    const region = page.getByRole('region', { name: /^Pagar / });
    await expect(region.getByText('Pagar con tu tarjeta guardada')).toBeVisible();
    await expect(region.getByText(/Visa ···· 4242/)).toBeVisible();
    await region.getByRole('button', { name: 'Pagar con tarjeta' }).click();
    await expect(page.getByTestId('mock-card')).toBeVisible();
    await page.getByRole('button', { name: 'Cancelar' }).click();
    await expect(page.getByTestId('mock-card')).toHaveCount(0);
  }
});

test('pedidos y saldo', async ({ page }) => {
  await login(page, '/panel/pedidos/');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Pedidos');
  // Solo los pendientes: el pedido ya activo no sale en la lista (su ficha sigue abriéndose).
  await expect(page.getByRole('link', { name: 'N.º 4815162342' })).toHaveCount(0);
  await page.getByRole('link', { name: 'N.º 4815162399' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Pedido n.º 4815162399');
  await expect(page.getByRole('table', { name: 'Líneas del pedido' })).toContainText('espiga-obrador-demo.es');
  await page.goto('/panel/pedidos/1201/');
  await expect(page.getByRole('table', { name: 'Líneas del pedido' })).toContainText('Hosting Web - Premium');
  await page.goto('/panel/pedidos/999999/');
  await expect(page.getByText('No encontramos esta página')).toBeVisible();

  await page.goto('/panel/saldo/');
  await expect(page.getByTestId('credit-balance')).toBeVisible();
  await expect(page.getByRole('table', { name: 'Movimientos del saldo' })).toContainText('Abono por incidencia');
  await expect(page.getByRole('table', { name: 'Pagos y devoluciones' }).getByRole('row')).not.toHaveCount(0);
});

test('formas de pago: cuenta SEPA, predeterminada, borrar, tarjeta y una ajena', async ({ page }) => {
  await login(page, '/panel/formas-de-pago/');
  const rows = page.getByTestId('paymethod-row');
  const before = await rows.count();

  // IBAN mal → error en el campo; bien → aparece con solo los 4 últimos dígitos.
  await page.getByLabel('IBAN').fill('ES00 2100 0418 4502 0005 1332');
  await page.getByRole('checkbox', { name: /orden de domiciliación SEPA/ }).check();
  await page.getByRole('button', { name: 'Guardar cuenta' }).click();
  await expect(page.getByText('El IBAN no es válido')).toBeVisible();
  await page.getByLabel('IBAN').fill('ES91 2100 0418 4502 0005 1332');
  await page.getByRole('checkbox', { name: /orden de domiciliación SEPA/ }).check();
  await page.getByRole('button', { name: 'Guardar cuenta' }).click();
  await expect(page.getByTestId('flash')).toContainText('Cuenta ES91 •••• 1332 guardada');
  await expect(rows).toHaveCount(before + 1);
  await expect(page.locator('body')).not.toContainText('2100 0418 4502');

  const added = rows.filter({ hasText: '1332' }).last();
  await added.getByRole('button', { name: 'Hacer predeterminada' }).click();
  await expect(added.getByText('Predeterminada')).toBeVisible();
  await added.getByRole('button', { name: 'Eliminar' }).click();
  await added.getByRole('button', { name: 'Sí, eliminar' }).click();
  await expect(rows).toHaveCount(before);

  // La tarjeta de la demo vuelve a ser la predeterminada.
  const visa = rows.filter({ hasText: '4242' }).first();
  if (await visa.getByRole('button', { name: 'Hacer predeterminada' }).count()) {
    await visa.getByRole('button', { name: 'Hacer predeterminada' }).click();
    await expect(visa.getByText('Predeterminada')).toBeVisible();
  }

  // Tarjeta nueva con la tarjeta de prueba del simulado.
  await page.getByRole('button', { name: 'Añadir tarjeta' }).click();
  await expect(page.getByTestId('mock-card')).toBeVisible();
  await page.getByRole('checkbox', { name: /predeterminada/ }).first().uncheck();
  const cards = rows.filter({ hasText: '4242' });
  const cardsBefore = await cards.count();
  await page.getByRole('button', { name: 'Guardar tarjeta' }).click();
  await expect(page.getByTestId('flash')).toContainText('···· 4242 guardada');
  await expect(cards).toHaveCount(cardsBefore + 1);
  await cards.last().getByRole('button', { name: 'Eliminar' }).click();
  await cards.last().getByRole('button', { name: 'Sí, eliminar' }).click();
  await expect(cards).toHaveCount(cardsBefore);

  // Ataque: se cambia en el navegador el id del formulario por el de la tarjeta del otro cliente (303).
  const row = rows.first();
  await row.getByRole('button', { name: 'Eliminar' }).click();
  await row.locator('input[name="payMethodId"]').evaluate(el => ((el as HTMLInputElement).value = '303'));
  await row.getByRole('button', { name: 'Sí, eliminar' }).click();
  await expect(row.getByText('No encontramos ese elemento en tu cuenta.')).toBeVisible();
});

test('mi cuenta: datos de facturación con VIES y validación', async ({ page }) => {
  await login(page, '/panel/cuenta/');
  await expect(page.getByRole('navigation', { name: 'Secciones de Mi cuenta' }).getByRole('link', { name: 'Datos de facturación' })).toHaveAttribute('aria-current', 'page');
  await expect(page.getByText('demo@cloudin.test')).toBeVisible();

  const nif = page.getByLabel('NIF, NIE, CIF o NIF-IVA');
  await nif.fill('12345678A');
  await page.getByRole('button', { name: 'Guardar datos' }).click();
  await expect(page.getByText('El NIF, NIE o CIF no es válido.')).toBeVisible();
  await expect(nif).toHaveValue('12345678A');

  await page.getByLabel('País').selectOption('FR');
  await nif.fill('FR12345678901');
  await page.getByRole('button', { name: 'Comprobar en VIES' }).click();
  await expect(page.getByText('NIF-IVA válido en VIES')).toBeVisible();

  await page.getByLabel('País').selectOption('ES');
  // El CIF de la demo (B00000001) es inventado y no pasa la validación: se pone uno con dígito de control bueno.
  await nif.fill('B00000000');
  const city = page.getByLabel('Población');
  await city.fill('Gijón');
  await page.getByRole('button', { name: 'Guardar datos' }).click();
  await expect(page.getByTestId('flash')).toContainText('Datos de facturación guardados.');
  await expect(page.getByLabel('Población')).toHaveValue('Gijón');
  await page.getByLabel('Población').fill('Oviedo');
  await page.getByRole('button', { name: 'Guardar datos' }).click();
  await expect(page.getByTestId('flash')).toContainText('Datos de facturación guardados.');
  await expect(page.getByLabel('Población')).toHaveValue('Oviedo');
});

test('mi cuenta: contactos (crear, editar, borrar) y uno ajeno', async ({ browser }) => {
  const ctx = await browser.newContext();
  const page = await ctx.newPage();
  await login(page, '/panel/cuenta/contactos/');
  await expect(page.getByRole('table', { name: 'Contactos de la cuenta' })).toContainText('Pablo Contable Demo');
  await page.getByRole('link', { name: 'Nuevo contacto' }).click();
  await page.getByLabel('Nombre', { exact: true }).fill('Prueba');
  await page.getByLabel('Apellidos').fill('Contacto E2E');
  await page.getByLabel('Correo electrónico', { exact: true }).fill('no-es-un-email');
  await page.getByLabel('Dirección', { exact: true }).fill('Calle 1');
  await page.getByLabel('Código postal').fill('33001');
  await page.getByLabel('Población').fill('Oviedo');
  await page.getByLabel('Provincia').fill('Asturias');
  await page.getByRole('button', { name: 'Crear contacto' }).click();
  await expect(page.getByText('Escribe un email válido.')).toBeVisible();
  await page.getByLabel('Correo electrónico', { exact: true }).fill('e2e@cloudin.test');
  await page.getByRole('button', { name: 'Crear contacto' }).click();
  await expect(page).toHaveURL(/\/panel\/cuenta\/contactos\/$/);
  await expect(page.getByTestId('flash')).toContainText('Contacto creado.');
  await page.getByRole('link', { name: 'Prueba Contacto E2E' }).first().click();
  await page.getByLabel('Apellidos').fill('Contacto Editado');
  await page.getByRole('button', { name: 'Guardar contacto' }).click();
  await expect(page.getByTestId('flash')).toContainText('Contacto guardado.');
  await page.getByRole('button', { name: 'Borrar contacto' }).click();
  await page.getByRole('button', { name: 'Sí, borrar' }).click();
  await expect(page).toHaveURL(/\/panel\/cuenta\/contactos\/$/);
  await expect(page.getByTestId('flash')).toContainText('Contacto borrado.');
  await expect(page.getByRole('table', { name: 'Contactos de la cuenta' })).not.toContainText('Contacto Editado');
  await ctx.close();

  // El contacto 401 es de la demo (9001): el otro cliente recibe el 404 del panel.
  const otherCtx = await browser.newContext();
  const other = await otherCtx.newPage();
  await login(other, '/panel/cuenta/contactos/', OTHER);
  await expect(other.getByText('Todavía no tienes contactos')).toBeVisible();
  await other.goto('/panel/cuenta/contactos/401/');
  await expect(other.getByText('No encontramos esta página')).toBeVisible();
  await expect(other.locator('body')).not.toContainText('Pablo');
  await otherCtx.close();
});

test('seguridad: sesiones, contraseña y 2FA completo (en una cuenta nueva)', async ({ page }) => {
  // Cuenta nueva para no dejar nunca el 2FA puesto en la de la demo, que comparten las demás pruebas.
  const email = `cuenta-2fa-${Date.now()}@cloudin.test`;
  await page.goto('/registro/');
  await page.getByLabel('Nombre', { exact: true }).fill('Dos');
  await page.getByLabel('Apellidos').fill('Pasos Demo');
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
  await page.waitForURL(url => url.pathname === '/panel/' || url.pathname === '/iniciar-sesion/');
  // Con la máquina muy cargada, la primera lectura de la sesión puede fallar y el panel manda al acceso:
  // entonces se entra con la cuenta recién creada.
  if (new URL(page.url()).pathname === '/iniciar-sesion/') await login(page, '/panel/', { email, password: 'ClaveSegura2026' });

  await page.goto('/panel/cuenta/seguridad/');
  await expect(page.getByTestId('session-row').filter({ hasText: 'Esta sesión' })).toHaveCount(1);
  await page.getByRole('button', { name: 'Enviarme el enlace para cambiarla' }).click();
  await expect(page.getByText(/Te hemos enviado un email/)).toBeVisible();

  await page.getByRole('button', { name: 'Activar verificación en dos pasos' }).click();
  const secret = (await page.getByTestId('totp-secret').innerText()).replace(/\s/g, '');
  await page.getByLabel('Código de la aplicación').fill('000000');
  await page.getByRole('button', { name: 'Confirmar y activar' }).click();
  await expect(page.getByText(/El código no es correcto/)).toBeVisible();
  await page.getByLabel('Código de la aplicación').fill(authenticator.generate(secret));
  await page.getByRole('button', { name: 'Confirmar y activar' }).click();
  await expect(page.getByTestId('recovery-codes').getByRole('listitem')).toHaveCount(8);
  const recovery = await page.getByTestId('recovery-codes').getByRole('listitem').first().innerText();
  await page.getByRole('button', { name: 'Ya los he guardado' }).click();
  // Se recarga la página: la sesión actual sigue viva (se marca como verificada al activar).
  await expect(page.getByTestId('flash')).toContainText('Verificación en dos pasos activada.');
  await expect(page.getByText('Activada', { exact: true })).toBeVisible();
  await expect(page.getByText(/Códigos de recuperación sin usar/)).toContainText('8');

  await page.getByLabel('Código de confirmación').fill(recovery);
  await page.getByRole('button', { name: 'Desactivar' }).click();
  await expect(page.getByText('Desactivada', { exact: true })).toBeVisible();
});

test('móvil a 390 px: sin scroll horizontal en el área', async ({ browser }) => {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  const page = await ctx.newPage();
  await login(page, '/panel/facturas/');
  for (const url of ['/panel/facturas/', '/panel/pedidos/', '/panel/saldo/', '/panel/formas-de-pago/', '/panel/cuenta/', '/panel/cuenta/contactos/', '/panel/cuenta/seguridad/']) {
    await page.goto(url);
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    await expectNoHorizontalScroll(page);
  }
  const href = await firstInvoiceHref(page);
  await page.goto(href ?? '/panel/facturas/');
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await expectNoHorizontalScroll(page);
  await ctx.close();
});
