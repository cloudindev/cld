// Comprobación de SOLO LECTURA del área «baremetal» contra el WHMCS real (fecha: 2026-12-19).
// Lee el catálogo (GetProducts) y TODOS los servicios (GetClientsProducts, paginado) y comprueba con datos
// reales la clasificación en rutas, la extracción de especificaciones (sin secretos) y los planes a los que
// se podría cambiar. Prueba además si la credencial ya tiene GetClientsAddons. Nunca llama a acciones que
// escriben (ni siquiera UpgradeProduct con calconly).
// No imprime datos personales: solo recuentos, nombres de producto o de opción y si algo falla.
// Uso: npx tsx tools/panel/baremetal-check.ts   (directo; la IP local debe estar en la lista blanca de WHMCS)
import { config } from 'dotenv';
import { HttpBilling, toService } from '../../server/providers/billing/http';
import * as S from '../../server/providers/billing/schemas';
import { classifyProduct } from '../../server/panel/classify';
import { routeOf } from '../../server/baremetal/sections';
import { extractSpecs, isSecretFieldName } from '../../server/baremetal/specs';
import { upgradeCandidates } from '../../server/baremetal/upgrade';
import { isProviderError } from '../../server/providers/errors';

config({ path: '.env.local', quiet: true });

async function main() {
  const e = process.env;
  if (!e.WHMCS_API_URL || !e.WHMCS_IDENTIFIER || !e.WHMCS_SECRET) throw new Error('faltan las variables de WHMCS');
  const b = new HttpBilling({ apiUrl: e.WHMCS_API_URL, identifier: e.WHMCS_IDENTIFIER, secret: e.WHMCS_SECRET, writeEnabled: false });
  const catalog = await b.listProducts();

  // Todos los servicios (sin filtrar por cliente: es una lectura de administración para el recuento).
  const services = [];
  for (let page = 0; page < 40; page += 1) {
    const body = new URLSearchParams({ action: 'GetClientsProducts', responsetype: 'json', identifier: e.WHMCS_IDENTIFIER, secret: e.WHMCS_SECRET, limitstart: String(page * 250), limitnum: '250' });
    const raw: unknown = await fetch(e.WHMCS_API_URL, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body }).then(r => r.json());
    const parsed = S.getClientsProductsSchema.parse(S.stripSecrets(raw));
    services.push(...parsed.products.map(toService));
    if (parsed.products.length < 250) break;
  }

  const counts: Record<string, { all: number; active: number }> = {};
  let withSpecs = 0;
  let secretFields = 0;
  let withCandidates = 0;
  const optionLabels = new Set<string>();
  let leaked = false;
  for (const s of services) {
    const p = catalog.find(x => x.pid === s.pid);
    const classification = classifyProduct({ productName: s.productName, groupName: s.groupName, type: p?.type, module: p?.module, hasServer: s.serverId !== null });
    const route = routeOf(classification) ?? 'web-cloud';
    counts[route] ??= { all: 0, active: 0 };
    counts[route].all += 1;
    if (s.status === 'Active') counts[route].active += 1;
    if (route === 'web-cloud') continue;
    const specs = extractSpecs(s);
    if (specs.cpu || specs.ram || specs.disk || specs.os || specs.other.length) withSpecs += 1;
    for (const f of [...s.customFields.map(x => x.name), ...s.configOptions.map(x => x.option)]) {
      if (isSecretFieldName(f)) secretFields += 1;
      else optionLabels.add(f.slice(0, 40));
    }
    // Ningún valor de un campo con nombre de secreto puede salir en las especificaciones.
    const secretValues = s.customFields.filter(f => isSecretFieldName(f.name) && f.value.length > 3).map(f => f.value);
    if (secretValues.some(v => JSON.stringify(specs).includes(v))) leaked = true;
    if (upgradeCandidates({ ...s, classification }, catalog).length > 0) withCandidates += 1;
  }

  console.log(`Catálogo: ${catalog.length} productos. Servicios: ${services.length}.`);
  for (const [route, c] of Object.entries(counts)) console.log(`  ${route.padEnd(10)} ${String(c.all).padStart(4)} servicios (${c.active} activos)`);
  console.log(`Bare Metal y Otros: ${withSpecs} con especificaciones; ${withCandidates} con planes a los que cambiar; ${secretFields} campos con nombre de secreto (ocultos).`);
  console.log(`Nombres de opciones y campos visibles: ${[...optionLabels].slice(0, 25).join(' | ') || '—'}`);
  console.log(`¿Algún secreto en las especificaciones? ${leaked ? 'SÍ (ERROR)' : 'no'}`);

  // Permisos (lecturas): GetClientsAddons y UpgradeProduct con calconly=true.
  const sample = services.find(s => s.status === 'Active' && routeOf(classifyProduct({ productName: s.productName, groupName: s.groupName })) !== null);
  const probe = async (label: string, fn: () => Promise<unknown>) => {
    try {
      await fn();
      console.log(`  ${label}: permitido`);
    } catch (error) {
      console.log(`  ${label}: ${isProviderError(error) ? error.kind : 'error'}`);
    }
  };
  console.log('Permisos de la credencial:');
  if (sample) {
    await probe('GetClientsAddons', () => b.listAddons(sample.clientId));
  }
  // UpgradeProduct (aunque sea con calconly) y AddCancelRequest no se prueban: son acciones de escritura
  // en WHMCS y aquí solo se lee. Su permiso se comprueba al activarlas (docs/panel/decisions.md).
  console.log('  UpgradeProduct y AddCancelRequest: no se prueban (son acciones de escritura).');
}

main().catch(err => {
  console.error('falló:', err instanceof Error ? err.message.slice(0, 200) : 'error');
  process.exit(1);
});
