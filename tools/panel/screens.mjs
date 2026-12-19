// Capturas de revisión del panel (NOTAS.md, punto 55): npx tsx tools/panel/screens.mjs [panel|auth|compra]. Guarda en _screens/ (fuera de git).
import { chromium } from '@playwright/test';
import { mkdirSync } from 'node:fs';
const BASE = process.env.BASE_URL ?? 'http://localhost:3210';
const OUT = new URL('../../_screens/', import.meta.url).pathname;
const which = process.argv[2] ?? 'all';
const filter = process.argv[3] ? new RegExp(process.argv[3]) : null;
const DEMO = { email: 'demo@cloudin.test', password: 'Cloudin-Demo-2026' };
const VIEWS = [{ name: '1440', viewport: { width: 1440, height: 900 } }, { name: '390', viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true }];
const SKIP = /\/(pdf|whmcs|adjuntos|enviar|responder|cerrar|salir)\/|\/panel\/confirmar\/|\?.*accion=/;
const slug = p => p.replace(/^\/|\/$/g, '').replace(/[^a-z0-9]+/gi, '_') || 'home';
const report = [];
async function shot(page, dir, name) {
  await page.waitForLoadState("networkidle").catch(() => {});
  mkdirSync(`${OUT}${dir}`, { recursive: true });
  const ov = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  const h1 = await page.locator('h1').first().textContent().catch(() => '');
  report.push(`${dir}/${name} overflow=${ov} h1=${(h1 ?? '').trim().slice(0, 60)}`);
  await page.screenshot({ path: `${OUT}${dir}/${name}.png`, fullPage: true });
}
async function login(page, next = '/panel/') {
  await page.goto(`${BASE}/iniciar-sesion/?next=${encodeURIComponent(next)}`);
  await page.getByLabel('Correo electrónico').fill(DEMO.email);
  await page.locator('input[name="password"]').fill(DEMO.password);
  await page.getByRole('button', { name: 'Iniciar sesión' }).click();
  await page.waitForURL(u => u.pathname.startsWith(next));
}
const browser = await chromium.launch();
for (const v of VIEWS) {
  const ctx = await browser.newContext({ viewport: v.viewport, isMobile: v.isMobile, hasTouch: v.hasTouch, locale: 'es-ES' });
  const page = await ctx.newPage();
  const errs = [];
  page.on('console', m => { if (m.type() === 'error') errs.push(`${page.url()} ${m.text().slice(0, 150)}`); });
  if (which === 'all' || which === 'auth') {
    for (const p of ['/iniciar-sesion/', '/registro/', '/recuperar/']) { await page.goto(BASE + p); await shot(page, `auth-${v.name}`, slug(p)); }
    await page.goto(BASE + '/iniciar-sesion/');
    await page.getByLabel('Correo electrónico').fill(DEMO.email);
    await page.locator('input[name="password"]').fill('mala-clave-123');
    await page.getByRole('button', { name: 'Iniciar sesión' }).click();
    await page.waitForTimeout(1500);
    await shot(page, `auth-${v.name}`, 'login_error');
  }
  if (which === 'all' || which === 'compra') {
    const d = `compra-${v.name}`;
    await page.goto(`${BASE}/comprar/?pid=2&billingcycle=annually`); await shot(page, d, '1_producto');
    await page.getByRole('button', { name: 'Añadir y continuar' }).click(); await page.waitForURL('**/comprar/configurar/');
    await shot(page, d, '2_configurar');
    await page.getByLabel('Dominio que quieres registrar').fill(`revision-${Date.now().toString(36)}.es`);
    await page.getByRole('button', { name: 'Comprobar y añadir' }).click();
    await page.waitForTimeout(3000);
    await page.getByTestId('domain-chosen').waitFor();
    await shot(page, d, '2b_configurar_dominio');
    await page.getByRole('button', { name: 'Continuar' }).click(); await page.waitForURL('**/comprar/cuenta/');
    await shot(page, d, '3_cuenta');
    await page.getByLabel('Correo electrónico').first().fill(DEMO.email);
    await page.locator('#login-password').fill(DEMO.password);
    await page.getByRole('button', { name: 'Entrar y continuar' }).click(); await page.waitForURL('**/comprar/revision/');
    await shot(page, d, '4_revision');
    await page.getByRole('radio', { name: /Transferencia/ }).check();
    await page.getByRole('checkbox', { name: /aviso legal y las condiciones/ }).check();
    await page.getByRole('checkbox', { name: /empiece ya/ }).check();
    await page.getByRole('button', { name: /^Confirmar pedido/ }).click();
    await page.waitForURL(u => !u.pathname.endsWith('/revision/'));
    await page.waitForLoadState('networkidle');
    await shot(page, d, '5_' + slug(new URL(page.url()).pathname));
    await page.goto(`${BASE}/comprar/dominio/?q=revision-busqueda`); await shot(page, d, '6_dominio_busqueda');
    await page.goto(`${BASE}/comprar/dominio/?tipo=transferir&q=ocupado-demo.es`); await shot(page, d, '7_transferir');
    await page.goto(`${BASE}/comprar/`); await shot(page, d, '0_comprar_vacio');
    // Segundo pedido, con tarjeta: paso de pago (pasarela simulada) y confirmación pagada. Desde cero, sin sesión.
    await ctx.clearCookies();
    await page.goto(`${BASE}/comprar/?pid=1&billingcycle=annually`);
    await page.getByRole('button', { name: 'Añadir y continuar' }).click(); await page.waitForURL('**/comprar/configurar/');
    await page.getByLabel('Dominio que quieres registrar').fill(`revision-pago-${Date.now().toString(36)}.es`);
    await page.getByRole('button', { name: 'Comprobar y añadir' }).click();
    await page.waitForTimeout(3000);
    await page.getByRole('button', { name: 'Continuar' }).click(); await page.waitForURL('**/comprar/cuenta/');
    await page.getByLabel('Correo electrónico').first().fill(DEMO.email);
    await page.locator('#login-password').fill(DEMO.password);
    await page.getByRole('button', { name: 'Entrar y continuar' }).click(); await page.waitForURL('**/comprar/revision/');
    await page.getByRole('radio', { name: /Tarjeta/ }).check();
    await page.getByRole('checkbox', { name: /aviso legal y las condiciones/ }).check();
    await page.getByRole('checkbox', { name: /empiece ya/ }).check();
    await page.getByRole('button', { name: /^Confirmar pedido/ }).click(); await page.waitForURL('**/comprar/pago/');
    await shot(page, d, '4b_pago');
    await page.getByRole('button', { name: /con la tarjeta de prueba/ }).click(); await page.waitForURL('**/comprar/confirmacion/');
    await shot(page, d, '5b_confirmacion_pagada');
    await ctx.clearCookies();
  }
  if (which === 'all' || which === 'panel') {
    await login(page);
    const { allNavHrefs } = await import('../../components/panel/shell/nav-model.ts').catch(() => ({ allNavHrefs: null }));
    const queue = allNavHrefs ? [...allNavHrefs(), '/panel/soporte/nuevo/'] : ['/panel/'];
    const seen = new Set();
    while (queue.length) {
      const href = queue.shift();
      if (seen.has(href)) continue; seen.add(href);
      if (filter && !filter.test(href)) { /* still crawl */ }
      await page.goto(BASE + href);
      if (!filter || filter.test(href)) await shot(page, `panel-${v.name}`, slug(href.replace('/panel/', '')));
      const links = await page.locator('main a[href^="/panel/"]').evaluateAll(as => as.map(a => a.getAttribute('href') ?? ''));
      for (const l of links) { const c = l.split('#')[0]; if (c && !SKIP.test(c) && !seen.has(c)) queue.push(c); }
    }
  }
  report.push(...errs.map(e => 'CONSOLE ' + e));
  await ctx.close();
}
await browser.close();
console.log(report.join('\n'));
