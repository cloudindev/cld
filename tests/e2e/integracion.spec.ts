import { expect, test, type Browser, type Page } from '@playwright/test';
import { expectNoHorizontalScroll, login } from './helpers';
import { allNavHrefs } from '../../components/panel/shell/nav-model';

// Integración de las áreas (2026-12-19, NOTAS.md punto 53): recorrido por todo el panel a 1440 y 390 px
// (sin errores de consola, sin 404, sin scroll horizontal) y los enlaces entre áreas: Resumen por universos,
// «Abrir ticket» con el servicio, Dominios › Registrar/Transferir → /comprar/ y el menú de la cuenta en la web.

// Rutas que no son páginas (descargas, POST, SSO) o que cambian algo: el recorrido no las sigue.
const SKIP = /\/(pdf|whmcs|adjuntos|enviar|responder|cerrar|salir)\/|\/panel\/confirmar\/|\/cancelar\//;

async function crawlPanel(page: Page, limit: number): Promise<string[]> {
  const seen = new Set<string>();
  const queue = [...allNavHrefs(), '/panel/soporte/nuevo/'];
  const visited: string[] = [];
  const consoleErrors: string[] = [];
  const bad: string[] = [];
  page.on('console', m => {
    if (m.type() === 'error') consoleErrors.push(`${page.url()} · ${m.text().slice(0, 160)}`);
  });
  page.on('response', r => {
    const u = new URL(r.url());
    if (u.origin === new URL(page.url() || 'http://x').origin && r.status() >= 400 && !u.pathname.startsWith('/_next/')) bad.push(`${r.status()} ${u.pathname}`);
  });
  while (queue.length > 0 && visited.length < limit) {
    const href = queue.shift()!;
    if (seen.has(href)) continue;
    seen.add(href);
    const r = await page.goto(href);
    visited.push(href);
    expect(r?.status(), href).toBeLessThan(400);
    await expect(page.getByRole('heading', { level: 1 }).first(), href).toBeVisible();
    await expect(page.getByText('No encontramos esta página'), href).toHaveCount(0);
    await expectNoHorizontalScroll(page);
    const links = await page.locator('main a[href^="/panel/"]').evaluateAll(as => as.map(a => (a as HTMLAnchorElement).getAttribute('href') ?? ''));
    for (const l of links) {
      const clean = l.split('#')[0]!;
      if (!clean || SKIP.test(clean) || seen.has(clean)) continue;
      queue.push(clean);
    }
  }
  expect(consoleErrors, consoleErrors.join('\n')).toEqual([]);
  expect(bad, bad.join('\n')).toEqual([]);
  return visited;
}

async function mobilePage(browser: Browser): Promise<Page> {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  return ctx.newPage();
}

test('recorrido por todo el panel a 1440 px: sin errores, sin 404 y sin scroll horizontal', async ({ browser }) => {
  test.setTimeout(300_000);
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await ctx.newPage();
  await login(page);
  const visited = await crawlPanel(page, 90);
  expect(visited.length).toBeGreaterThan(40);
  await ctx.close();
});

test('recorrido por todo el panel a 390 px: sin errores, sin 404 y sin scroll horizontal', async ({ browser }) => {
  test.setTimeout(300_000);
  const page = await mobilePage(browser);
  await login(page);
  const visited = await crawlPanel(page, 90);
  expect(visited.length).toBeGreaterThan(40);
  await page.context().close();
});

test('el menú se recorre con clics: cada universo abre su primera sección', async ({ page }) => {
  await login(page);
  const nav = page.getByRole('navigation', { name: 'Secciones del panel' });
  for (const [label, path] of [['Bare Metal', '/panel/bare-metal/vps/'], ['Web Cloud', '/panel/web-cloud/alojamientos/'], ['Dominios', '/panel/dominios/'], ['Otros', '/panel/otros/'], ['Inicio', '/panel/']] as const) {
    await nav.getByRole('link', { name: label }).click();
    await page.waitForURL(u => u.pathname === path);
    await expect(nav.getByRole('link', { name: label })).toHaveAttribute('aria-current', 'page');
  }
});

test('Resumen: accesos a cada sección con su número', async ({ page }) => {
  await login(page);
  const links = page.getByRole('navigation', { name: 'Ir a mis servicios' });
  for (const name of [/^VPS \(\d+\)$/, /^Dedicados \(\d+\)$/, /^Alojamientos \(\d+\)$/, /^Correo \(\d+\)$/, /^Dominios \(\d+\)$/, /^Servicios \(\d+\)$/]) {
    await expect(links.getByRole('link', { name })).toBeVisible();
  }
  await links.getByRole('link', { name: /^Alojamientos/ }).click();
  await page.waitForURL('**/panel/web-cloud/alojamientos/');
});

test('«Abrir ticket» de un servicio llega a Soporte con el servicio elegido', async ({ page }) => {
  await login(page, '/panel/bare-metal/vps/5201/');
  const link = page.locator('main a[href^="/panel/soporte/nuevo/?servicio=5201"]').first();
  await expect(link).toBeVisible();
  await link.click();
  await page.waitForURL(u => u.pathname === '/panel/soporte/nuevo/');
  await expect(page.locator('select[name="related"]')).toHaveValue(/5201/);
});

test('Dominios › Registrar y Transferir entregan el dominio a la compra', async ({ page }) => {
  await login(page, '/panel/dominios/registrar/');
  await page.goto('/panel/dominios/registrar/?q=integracion-espiga-nuevo');
  const register = page.locator('a[href^="/comprar/?dominio="]').first();
  await expect(register).toBeVisible();
  const wanted = new URL(await register.getAttribute('href') ?? '', 'http://x').searchParams.get('dominio')!;
  await register.click();
  await page.waitForURL(u => u.pathname === '/comprar/dominio/');
  await expect(page.getByTestId('domain-results')).toContainText(wanted);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Busca tu dominio');

  await page.goto('/panel/dominios/transferir/?dominio=mi-web-de-fuera.com');
  await page.locator('a[href^="/comprar/?dominio="]').first().click();
  await page.waitForURL(u => u.pathname === '/comprar/dominio/' && u.searchParams.get('tipo') === 'transferir');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Transfiere tu dominio');
  await expect(page.getByTestId('domain-results')).toContainText('mi-web-de-fuera.com');
});

test('cabecera de la web con sesión: menú de la cuenta con los universos', async ({ page }) => {
  await login(page);
  await page.goto('/hosting/');
  await page.getByTestId('site-account').click();
  for (const name of ['Ir al panel', 'Mis dominios', 'Mis alojamientos', 'Mis servidores', 'Facturas', 'Soporte', 'Mi cuenta', 'Cerrar sesión']) {
    await expect(page.getByRole('menuitem', { name })).toBeVisible();
  }
  await page.getByRole('menuitem', { name: 'Mis dominios' }).click();
  await page.waitForURL('**/panel/dominios/');
});
