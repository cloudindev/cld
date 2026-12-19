import { expect, test, type Page } from '@playwright/test';
import { DEMO, expectNoHorizontalScroll, login } from './helpers';

// Área «baremetal» (VPS, dedicados, licencias, IP y Otros) con proveedores simulados:
//   USE_MOCK_PROVIDERS=true RATE_LIMITS_RELAXED=true sh tools/serve.sh  (INFRA_PROVIDER pasa a «mock»)
// El simulado vive en memoria: las pruebas dejan cada máquina como estaba (encendida, sin snapshots nuevos).

const OTHER = { email: 'otro@cloudin.test', password: DEMO.password };

/** Si la acción pide confirmar la identidad, la confirma y vuelve a la página. */
async function confirmIdentity(page: Page): Promise<void> {
  await page.getByRole('link', { name: /Confirmar (ahora|mi identidad)/ }).first().click();
  await expect(page).toHaveURL(/\/panel\/confirmar\/\?next=/);
  await page.locator('input[name="password"]').fill(DEMO.password);
  await page.getByRole('button', { name: 'Confirmar' }).click();
  await page.waitForURL(url => !url.pathname.startsWith('/panel/confirmar/'));
}

test('listas: VPS, dedicados, licencias, IP y Otros con los datos de la demo', async ({ page }) => {
  await login(page, '/panel/bare-metal/vps/');
  const vps = page.getByRole('region', { name: /^VPS \(/ });
  await expect(vps.getByRole('link', { name: 'kvm.espiga-demo.es' })).toBeVisible();
  await expect(vps.getByRole('link', { name: 'vps1.espiga-demo.es' })).toBeVisible();
  await expect(vps).toContainText('198.51.100.20');
  await expect(page.getByText('VPS con Plesk', { exact: true })).toBeVisible();

  await page.goto('/panel/bare-metal/dedicados/');
  await expect(page.getByRole('link', { name: 'dedicado.espiga-demo.es' })).toBeVisible();
  await expect(page.getByRole('region', { name: /^Servidores dedicados/ })).toContainText('Suspendido');

  await page.goto('/panel/bare-metal/licencias/');
  await expect(page.getByRole('link', { name: 'Licencia Plesk Dominios ilimitados Int.' })).toBeVisible();

  await page.goto('/panel/bare-metal/ip/');
  await expect(page.getByRole('link', { name: '198.51.100.41' })).toBeVisible();

  await page.goto('/panel/otros/');
  await expect(page.getByRole('region', { name: 'Servicios de agencia' }).getByRole('link', { name: 'Plan SEO 10 palabras Basic' })).toBeVisible();
  // Lo cancelado va aparte, plegado.
  const past = page.getByRole('region', { name: /^Dados de baja o finalizados/ });
  await past.getByText('Ver los servicios anteriores').click();
  await expect(past.getByRole('link', { name: /Elementor Pro/ })).toBeVisible();
  await expect(past).toContainText('Cancelado');
  await expect(page.getByRole('region', { name: 'Servicios de agencia' }).getByRole('link', { name: 'Ticket' }).first()).toHaveAttribute('href', /\/panel\/soporte\/nuevo\/\?servicio=530\d/);
});

test('ficha de VPS: datos, características, complementos y facturas; nunca la contraseña de root', async ({ page }) => {
  await login(page, '/panel/bare-metal/vps/5202/');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('kvm.espiga-demo.es');
  await expect(page.getByRole('navigation', { name: 'Secciones del servicio' }).getByRole('link')).toHaveText(['Resumen', 'Gestión', 'Cambiar de plan', 'Cancelar']);
  const specs = page.getByRole('region', { name: 'Características' });
  await expect(specs).toContainText('2 vCPU');
  await expect(specs).toContainText('Debian 12');
  await expect(page.getByRole('region', { name: 'Más detalles' })).toContainText('Tienda online');
  await expect(page.getByRole('region', { name: 'Complementos' })).toBeVisible();
  await expect(page.getByRole('region', { name: 'Facturas de este servicio' })).toBeVisible();
  const html = await page.content();
  expect(html).not.toContain('demo-root-no-es-real');
  expect(html).not.toContain('Contraseña root');

  await page.goto('/panel/bare-metal/vps/5201/');
  await expect(page.getByRole('region', { name: 'Complementos' })).toContainText('Backup automatizado Int.');
  await page.goto('/panel/bare-metal/licencias/5205/');
  await expect(page.getByRole('region', { name: 'Características' })).toContainText('192.0.2.50');
  expect(await page.content()).not.toContain('PLSK.DEMO');
  await page.goto('/panel/bare-metal/dedicados/5203/');
  await expect(page.getByText('Servicio suspendido')).toBeVisible();
  await expect(page.getByRole('region', { name: 'Facturas de este servicio' }).getByRole('row')).not.toHaveCount(0);
});

test('gestión con el proveedor simulado: reiniciar, snapshot y apagar con confirmación de identidad', async ({ page }) => {
  await login(page, '/panel/bare-metal/vps/5202/gestion/');
  const power = page.getByRole('region', { name: 'Encendido' });
  await expect(power).toContainText('Encendido');

  // Reiniciar: casilla de confirmación.
  await power.getByText('Reiniciar', { exact: true }).click();
  await power.getByRole('checkbox').first().check();
  await power.getByRole('button', { name: 'Reiniciar: confirmar' }).click();
  await expect(power.getByText('Reiniciando el servidor')).toBeVisible();

  // Snapshot nuevo y borrado (deja la máquina como estaba).
  const snaps = page.getByRole('region', { name: /^Snapshots/ });
  await snaps.getByLabel('Nombre del snapshot').fill('Prueba e2e');
  await snaps.getByRole('button', { name: 'Crear snapshot' }).click();
  await expect(snaps.getByText('Snapshot creado.')).toBeVisible();
  await expect(snaps.getByRole('row', { name: /Prueba e2e/ })).toBeVisible();
  const row = snaps.getByRole('row', { name: /Prueba e2e/ });
  await row.getByText('Borrar', { exact: true }).click();
  await row.getByRole('checkbox').check();
  await row.getByRole('button', { name: 'Borrar: confirmar' }).click();
  if (await row.getByText('Confirma que eres tú').isVisible().catch(() => false)) {
    await confirmIdentity(page);
    const again = page.getByRole('region', { name: /^Snapshots/ }).getByRole('row', { name: /Prueba e2e/ });
    await again.getByText('Borrar', { exact: true }).click();
    await again.getByRole('checkbox').check();
    await again.getByRole('button', { name: 'Borrar: confirmar' }).click();
  }
  await expect(page.getByRole('region', { name: /^Snapshots/ }).getByRole('row', { name: /Prueba e2e/ })).toHaveCount(0);

  // Apagar: pide confirmar la identidad (ya confirmada arriba o ahora) y después enciende otra vez.
  const p2 = page.getByRole('region', { name: 'Encendido' });
  await p2.getByText('Apagar', { exact: true }).click();
  await p2.getByRole('checkbox').last().check();
  await p2.getByRole('button', { name: 'Apagar: confirmar' }).click();
  if (await p2.getByText('Confirma que eres tú').isVisible({ timeout: 3000 }).catch(() => false)) {
    await confirmIdentity(page);
    const p3 = page.getByRole('region', { name: 'Encendido' });
    await p3.getByText('Apagar', { exact: true }).click();
    await p3.getByRole('checkbox').last().check();
    await p3.getByRole('button', { name: 'Apagar: confirmar' }).click();
  }
  await expect(page.getByRole('region', { name: 'Encendido' }).getByText('Apagando el servidor.')).toBeVisible();
  await page.reload();
  await expect(page.getByRole('region', { name: 'Encendido' })).toContainText('Apagado');
  await page.getByRole('region', { name: 'Encendido' }).getByRole('button', { name: 'Encender' }).click();
  await expect(page.getByRole('region', { name: 'Encendido' }).getByText('Encendiendo el servidor')).toBeVisible();

  // Consola: enlace https de un solo uso.
  const consoleCard = page.getByRole('region', { name: 'Consola' });
  await consoleCard.getByRole('button', { name: 'Abrir consola' }).click();
  await expect(consoleCard.getByRole('link', { name: /Abrir la consola/ })).toHaveAttribute('href', /^https:\/\//);
});

test('VPS sin proveedor (CVPS con Plesk): cada gestión es un ticket con el servicio elegido', async ({ page }) => {
  await login(page, '/panel/bare-metal/vps/5201/gestion/');
  await expect(page.getByText('Este servidor se gestiona por ticket')).toBeVisible();
  await expect(page.getByRole('button', { name: /Reiniciar/ })).toHaveCount(0);
  const tasks = page.getByRole('region', { name: 'Gestión del servidor' });
  const first = tasks.getByRole('link', { name: 'Abrir ticket' }).first();
  await expect(first).toHaveAttribute('href', /\/panel\/soporte\/nuevo\/\?servicio=5201&asunto=Reiniciar/);
});

test('cambio de plan: precio de WHMCS (calconly) y pedido con confirmación', async ({ page }) => {
  await login(page, '/panel/bare-metal/vps/5202/plan/');
  await expect(page.getByRole('region', { name: 'Plan actual' })).toContainText('VPS KVM Starter Int.');
  await page.getByRole('radio', { name: /CVPS 1/ }).check();
  await page.getByRole('button', { name: 'Calcular precio' }).click();
  await expect(page.getByTestId('upgrade-quote')).toContainText('Cambio a CVPS 1');
  await page.getByLabel('Forma de pago').selectOption('banktransfer');
  await page.getByRole('checkbox', { name: /Quiero cambiar a CVPS 1/ }).check();
  await page.getByRole('button', { name: 'Confirmar cambio de plan' }).click();
  await expect(page.getByText('Pedido de cambio de plan creado')).toBeVisible();
  await expect(page.getByRole('link', { name: /^factura #\d+/ })).toHaveAttribute('href', /\/panel\/facturas\/\d+\/$/);

  // Un servicio sin otros planes en su grupo: presupuesto por ticket.
  await page.goto('/panel/otros/5301/plan/');
  await expect(page.getByText('No hay otros planes de este servicio')).toBeVisible();
  await expect(page.getByRole('link', { name: 'Pedir un cambio por ticket' })).toHaveAttribute('href', /servicio=5301/);
});

test('cancelación de un servicio de Otros: identidad, motivo y confirmación', async ({ page }) => {
  await login(page, '/panel/otros/5302/cancelar/');
  if (await page.getByText('Cancelación solicitada').isVisible().catch(() => false)) {
    // El simulado ya la tenía de una ejecución anterior con el mismo servidor.
    await expect(page.getByRole('link', { name: 'abre un ticket' })).toHaveAttribute('href', /servicio=5302/);
    return;
  }
  // Acabar de iniciar sesión cuenta como identidad confirmada (10 minutos); si no, se pide aquí.
  if (await page.getByText('Por seguridad, antes de cancelar').isVisible().catch(() => false)) {
    await confirmIdentity(page);
    await expect(page).toHaveURL(/\/panel\/otros\/5302\/cancelar\/$/);
  }
  await page.getByLabel('Motivo').fill('Lo gestionamos ahora internamente.');
  await page.getByRole('checkbox', { name: /Quiero cancelar/ }).check();
  await page.getByRole('button', { name: 'Solicitar la cancelación' }).click();
  await expect(page.getByText(/Solicitud de cancelación enviada|Cancelación solicitada/).first()).toBeVisible();
  await page.reload();
  await expect(page.getByText('Cancelación solicitada')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Solicitar la cancelación' })).toHaveCount(0);
});

test('propiedad: lo de otro cliente da 404 y no enseña nada; la ruta equivocada redirige a la buena', async ({ page }) => {
  await login(page, '/panel/bare-metal/vps/');
  for (const url of ['/panel/bare-metal/vps/6101/', '/panel/bare-metal/vps/6101/gestion/', '/panel/bare-metal/dedicados/6101/cancelar/', '/panel/otros/6101/plan/', '/panel/bare-metal/ip/abc/']) {
    const r = await page.goto(url);
    expect([200, 404], url).toContain(r?.status());
    await expect(page.getByText('No encontramos esta página')).toBeVisible();
    await expect(page.locator('body')).not.toContainText('taller-otro-demo.es');
  }
  await page.goto('/panel/bare-metal/vps/5203/');
  await expect(page).toHaveURL(/\/panel\/bare-metal\/dedicados\/5203\/$/);
  await page.goto('/panel/bare-metal/vps/5101/');
  await expect(page).toHaveURL(/\/panel\/web-cloud\/alojamientos\/5101\/$/);
});

test('el cliente 9002 no ve las máquinas de 9001', async ({ page }) => {
  await login(page, '/panel/bare-metal/vps/', OTHER);
  await expect(page.getByText('No tienes ningún VPS')).toBeVisible();
  for (const url of ['/panel/bare-metal/vps/5202/', '/panel/bare-metal/vps/5202/gestion/', '/panel/bare-metal/dedicados/5203/plan/', '/panel/otros/5301/cancelar/']) {
    await page.goto(url);
    await expect(page.getByText('No encontramos esta página')).toBeVisible();
    await expect(page.locator('body')).not.toContainText('espiga-demo');
  }
});

test('móvil a 390 px sin scroll horizontal', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await login(page, '/panel/bare-metal/vps/');
  for (const url of ['/panel/bare-metal/vps/', '/panel/bare-metal/vps/5202/', '/panel/bare-metal/vps/5202/gestion/', '/panel/bare-metal/vps/5202/plan/', '/panel/bare-metal/dedicados/5203/', '/panel/bare-metal/ip/', '/panel/otros/', '/panel/otros/5301/', '/panel/otros/5301/cancelar/']) {
    await page.goto(url);
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    await expectNoHorizontalScroll(page);
  }
});
