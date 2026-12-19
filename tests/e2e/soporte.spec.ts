import { expect, test } from '@playwright/test';
import { DEMO, expectNoHorizontalScroll, login } from './helpers';

// Área «soporte» con el WHMCS simulado: lista con filtros, conversación (pintado seguro), abrir con
// precarga y adjunto, responder, cerrar, descargas, contador del menú y propiedad (cliente 9002).
// Los tickets que crea cada prueba son nuevos: el simulado guarda el estado mientras vive el servidor.

const OTHER = { email: 'otro@cloudin.test', password: DEMO.password };
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');

test('lista: filtros con contadores, sin tickets ajenos y contador en el menú', async ({ page }) => {
  await login(page, '/panel/soporte/');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Soporte');
  const table = page.getByRole('table');
  await expect(table.getByRole('link', { name: 'No me llegan los correos de la web' })).toBeVisible();
  await expect(page.locator('body')).not.toContainText('Ticket de otro cliente');
  await expect(page.getByTestId('support-nav-badge')).toBeVisible();

  // Los filtros son enlaces normales (funcionan sin JavaScript); se abren por su URL para no depender de
  // lo que tarde la primera navegación de cliente en un servidor recién arrancado.
  await expect(page.getByTestId('filter-cerrados')).toHaveAttribute('href', '/panel/soporte/?estado=cerrados');
  await page.goto('/panel/soporte/?estado=cerrados');
  await expect(page.getByTestId('filter-cerrados')).toHaveAttribute('aria-current', 'page');
  await expect(page.getByRole('table').getByRole('link', { name: 'Factura con datos antiguos' })).toBeVisible();
  await expect(page.getByRole('table').getByRole('link', { name: 'No me llegan los correos de la web' })).toHaveCount(0);

  await page.goto('/panel/soporte/?estado=respondidos');
  await expect(page.getByTestId('filter-respondidos')).toHaveAttribute('aria-current', 'page');
  await expect(page.getByRole('table').getByRole('link', { name: /Error al pagar/ })).toBeVisible();
  await expect(page.getByText('Respuesta nueva').first()).toBeVisible();
});

test('ficha: el HTML de un mensaje se ve como texto y los adjuntos se descargan', async ({ page }) => {
  let dialogs = 0;
  page.on('dialog', d => { dialogs += 1; void d.dismiss(); });
  await login(page, '/panel/soporte/704/');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Error al pagar en la tienda <b>online</b>');
  await expect(page.getByTestId('ticket-message')).toHaveCount(2);
  await expect(page.getByTestId('ticket-message').first()).toContainText('<script>alert(2)</script>');
  await expect(page.locator('main img[src="x"]')).toHaveCount(0);
  await expect(page.locator('main script')).toHaveCount(0);
  await expect(page.getByRole('link', { name: 'https://panaderia-espiga-demo.es/tienda/' })).toHaveAttribute('rel', /nofollow/);
  await expect(page.getByRole('link', { name: 'panaderia-espiga-demo.es', exact: true })).toHaveAttribute('href', /^\/panel\/dominios\/panaderia-espiga-demo\.es\/?$/);

  const r = await page.request.get('/panel/soporte/704/adjuntos/7042/0/');
  expect(r.status()).toBe(200);
  expect(r.headers()['content-type']).toBe('image/png');
  expect(r.headers()['content-disposition']).toContain('attachment; filename="configuracion-pagos.png"');
  expect(r.headers()['x-content-type-options']).toBe('nosniff');
  expect(Buffer.from(await r.body()).equals(PNG)).toBe(true);
  expect(dialogs).toBe(0);
});

test('propiedad: el ticket, las respuestas y los adjuntos de otro cliente no se ven', async ({ page }) => {
  await login(page, '/panel/soporte/');
  const r = await page.goto('/panel/soporte/703/');
  expect([200, 404]).toContain(r?.status());
  await expect(page.getByText('No encontramos esta página')).toBeVisible();
  await expect(page.locator('body')).not.toContainText('Ticket de otro cliente');
  // Adjuntos: ticket ajeno, o respuesta ajena a través de un ticket propio.
  for (const url of ['/panel/soporte/703/adjuntos/7031/0/', '/panel/soporte/701/adjuntos/7031/0/', '/panel/soporte/704/adjuntos/7042/5/', '/panel/soporte/abc/adjuntos/0/0/']) {
    expect((await page.request.get(url)).status(), url).toBe(404);
  }
  // Responder o cerrar un ticket ajeno (con el origen correcto): 404 y nada cambia.
  const origin = new URL(page.url()).origin;
  const reply = await page.request.post('/panel/soporte/703/responder/', { headers: { Accept: 'application/json', Origin: origin }, multipart: { message: 'Respuesta que no debe llegar nunca' } });
  expect(reply.status()).toBe(404);
  const close = await page.request.post('/panel/soporte/703/cerrar/', { headers: { Accept: 'application/json', Origin: origin }, multipart: { x: '1' } });
  expect(close.status()).toBe(404);

  // El dueño (9002) lo sigue viendo abierto y sin esa respuesta.
  await page.context().clearCookies();
  await login(page, '/panel/soporte/703/', OTHER);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Ticket de otro cliente');
  await expect(page.locator('body')).not.toContainText('Respuesta que no debe llegar nunca');
  await expect(page.getByTestId('ticket-message')).toHaveCount(1);
});

test('mismo origen: un POST desde otra web se rechaza', async ({ page }) => {
  await login(page, '/panel/soporte/');
  const r = await page.request.post('/panel/soporte/701/cerrar/', { headers: { Accept: 'application/json', Origin: 'https://atacante.example' }, multipart: { x: '1' } });
  expect(r.status()).toBe(403);
  await page.goto('/panel/soporte/701/');
  await expect(page.getByRole('button', { name: 'Cerrar ticket' })).toBeVisible();
});

test('abrir un ticket desde un enlace con servicio y asunto, con adjunto; responder y cerrar', async ({ page }) => {
  await login(page, '/panel/soporte/nuevo/?servicio=5101&asunto=Acceso%20SSH');
  const form = page.getByTestId('ticket-form');
  await expect(form.getByLabel('Asunto')).toHaveValue('Acceso SSH');
  await expect(form.getByLabel(/Sobre qué servicio/)).toHaveValue('service:5101');
  await expect(form.getByLabel('Departamento')).toHaveValue('1');

  await form.getByLabel('Mensaje').fill('Necesito acceso SSH al alojamiento para instalar Composer.');
  await form.getByLabel(/Adjuntos/).setInputFiles({ name: 'captura.png', mimeType: 'image/png', buffer: PNG });
  await form.getByRole('button', { name: 'Enviar ticket' }).click();

  await expect(page).toHaveURL(/\/panel\/soporte\/\d+\/\?enviado=nuevo/);
  await expect(page.getByText('Ticket enviado.')).toBeVisible();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Acceso SSH');
  await expect(page.getByRole('complementary', { name: 'Datos del ticket' })).toContainText('panaderia-espiga-demo.es');
  const attachment = page.getByRole('link', { name: 'captura.png' });
  await expect(attachment).toBeVisible();
  const download = await page.request.get((await attachment.getAttribute('href'))!);
  expect(download.status()).toBe(200);

  const reply = page.getByTestId('reply-form');
  await reply.getByLabel('Tu respuesta').fill('Añado: lo necesito para el entorno de pruebas.');
  await reply.getByRole('button', { name: 'Enviar respuesta' }).click();
  await expect(page.getByText('Respuesta enviada.')).toBeVisible();
  await expect(page.getByTestId('ticket-message')).toHaveCount(2);
  await expect(page.getByRole('complementary', { name: 'Datos del ticket' })).toContainText('Esperando respuesta');

  await page.getByRole('button', { name: 'Cerrar ticket' }).click();
  await page.getByRole('button', { name: 'Sí, cerrarlo' }).click();
  await expect(page.getByText('Ticket cerrado.')).toBeVisible();
  await expect(page.getByTestId('reply-form')).toHaveCount(0);
  await expect(page.getByRole('link', { name: 'Abrir un ticket nuevo' })).toHaveAttribute('href', /servicio=5101/);
});

test('abrir: validación, tipo de adjunto no admitido y servicio ajeno en el enlace', async ({ page }) => {
  await login(page, '/panel/soporte/nuevo/?servicio=6101&asunto=Prueba');
  await expect(page.getByText('no está en tu cuenta')).toBeVisible();
  const form = page.getByTestId('ticket-form');
  await expect(form.getByLabel(/Sobre qué servicio/)).toHaveValue('');
  await expect(form.getByLabel(/Sobre qué servicio/).locator('option', { hasText: 'taller-otro' })).toHaveCount(0);

  await form.getByLabel('Departamento').selectOption({ label: 'Facturación' });
  await form.getByLabel('Mensaje').fill('Mensaje con un adjunto que no se admite.');
  await form.getByLabel(/Adjuntos/).setInputFiles({ name: 'pagina.html', mimeType: 'text/html', buffer: Buffer.from('<script>alert(1)</script>') });
  await expect(page.getByText('ese tipo de archivo no se admite').first()).toBeVisible();

  // Aunque el navegador se salte la comprobación, el servidor lo rechaza.
  const origin = new URL(page.url()).origin;
  const r = await page.request.post('/panel/soporte/nuevo/enviar/', {
    headers: { Accept: 'application/json', Origin: origin },
    multipart: { departmentId: '2', subject: 'Prueba', message: 'Mensaje con un adjunto que no se admite.', related: 'service:6101', attachments: { name: 'pagina.html', mimeType: 'text/html', buffer: Buffer.from('<b>x</b>') } },
  });
  expect(r.status()).toBe(422);
  const body = (await r.json()) as { fieldErrors?: Record<string, string> };
  expect(Object.keys(body.fieldErrors ?? {}).sort()).toEqual(['attachments']);
  const r2 = await page.request.post('/panel/soporte/nuevo/enviar/', {
    headers: { Accept: 'application/json', Origin: origin },
    multipart: { departmentId: '2', subject: 'Prueba', message: 'Intento con el servicio de otro cliente.', related: 'service:6101' },
  });
  expect(r2.status()).toBe(422);
  expect(((await r2.json()) as { fieldErrors?: Record<string, string> }).fieldErrors?.related).toContain('no está en tu cuenta');
});

test('móvil a 390 px: lista, ficha y formulario sin scroll horizontal', async ({ browser }) => {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  const page = await ctx.newPage();
  await login(page, '/panel/soporte/');
  await expectNoHorizontalScroll(page);
  for (const url of ['/panel/soporte/704/', '/panel/soporte/nuevo/', '/panel/soporte/?estado=cerrados']) {
    await page.goto(url);
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    await expectNoHorizontalScroll(page);
  }
  await ctx.close();
});

// Solo con un servidor arrancado con MOCK_WRITES_DISABLED=true (E2E_WRITES_DISABLED=true): las pantallas
// dicen que aún no está disponible y enlazan al área de clientes, sin formularios que no funcionarían.
test('escrituras apagadas: sin formularios y con alternativa', async ({ page }) => {
  test.skip(process.env.E2E_WRITES_DISABLED !== 'true', 'requiere MOCK_WRITES_DISABLED=true en el servidor');
  await login(page, '/panel/soporte/nuevo/');
  await expect(page.getByText('Todavía no disponible desde el panel')).toBeVisible();
  await expect(page.getByTestId('ticket-form')).toHaveCount(0);
  await expect(page.getByRole('link', { name: 'Abrir el ticket en el área de clientes' })).toHaveAttribute('href', /submitticket\.php$/);
  await page.goto('/panel/soporte/701/');
  await expect(page.getByTestId('reply-form')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Cerrar ticket' })).toHaveCount(0);
  await expect(page.getByRole('link', { name: 'Abrir este ticket en el área de clientes' })).toHaveAttribute('href', /viewticket\.php\?tid=CLD-482913$/);
  const origin = new URL(page.url()).origin;
  const r = await page.request.post('/panel/soporte/701/responder/', { headers: { Accept: 'application/json', Origin: origin }, multipart: { message: 'Esto no debe llegar a WHMCS.' } });
  expect(r.status()).toBe(503);
  expect(((await r.json()) as { reason?: string }).reason).toBe('writes_disabled');
});
