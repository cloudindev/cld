import { expect, type Page } from '@playwright/test';

/** Credenciales de la demo (SOLO con el WHMCS simulado). */
export const DEMO = { email: 'demo@cloudin.test', password: 'Cloudin-Demo-2026' };

export async function login(page: Page, next = '/panel/', creds = DEMO): Promise<void> {
  await page.goto(`/iniciar-sesion/?next=${encodeURIComponent(next)}`);
  await page.getByLabel('Correo electrónico').fill(creds.email);
  await page.locator('input[name="password"]').fill(creds.password);
  await page.getByRole('button', { name: 'Iniciar sesión' }).click();
  await page.waitForURL(url => url.pathname.startsWith(next.split('?')[0]!));
}

export async function expectNoHorizontalScroll(page: Page): Promise<void> {
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
}
