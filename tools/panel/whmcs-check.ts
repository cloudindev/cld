// Comprobación de SOLO LECTURA contra el WHMCS real: el adaptador (server/providers/billing/http.ts) lee y
// valida GetClientsProducts, GetClientsDomains, GetInvoices, GetInvoice y GetClientsDetails de UN cliente real.
// No imprime datos personales: solo ids internos, recuentos, estados y si hay contraseñas en la salida.
// Uso: npm run whmcs:check            (directo; la IP local debe estar en la lista blanca de WHMCS)
//      WHMCS_CHECK_PROXY=1 npm run whmcs:check   (además, por el reenviador de IP fija)
import { config } from 'dotenv';
import { HttpBilling } from '../../server/providers/billing/http';

config({ path: '.env.local', quiet: true });

async function run(label: string, proxy: boolean) {
  const e = process.env;
  if (!e.WHMCS_API_URL || !e.WHMCS_IDENTIFIER || !e.WHMCS_SECRET) throw new Error('faltan las variables de WHMCS');
  const b = new HttpBilling({
    apiUrl: e.WHMCS_API_URL,
    identifier: e.WHMCS_IDENTIFIER,
    secret: e.WHMCS_SECRET,
    proxyUrl: proxy ? e.WHMCS_PROXY_URL : undefined,
    proxyToken: proxy ? e.WHMCS_PROXY_TOKEN : undefined,
    writeEnabled: false, // jamás: esta comprobación solo lee
  });
  // Un cliente real con servicios: el primero de una página de servicios activos (solo se usa su id).
  const raw = await fetch(e.WHMCS_API_URL, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ action: 'GetClientsDomains', responsetype: 'json', identifier: e.WHMCS_IDENTIFIER, secret: e.WHMCS_SECRET, limitnum: '25', status: 'Active' }),
  }).then(r => r.json() as Promise<{ domains?: { domain?: { userid: number }[] } }>);
  const candidates = [...new Set((raw.domains?.domain ?? []).map(d => Number(d.userid)))];
  let clientId = candidates[0]!;
  for (const c of candidates) {
    if ((await b.listServices(c)).length > 0) { clientId = c; break; }
  }
  const [services, domains, invoices, details] = await Promise.all([b.listServices(clientId), b.listDomains(clientId), b.listInvoices(clientId, { limit: 25 }), b.getClientDetails(clientId)]);
  const firstInvoice = invoices.invoices[0] ? await b.getInvoice(invoices.invoices[0].invoiceId) : null;
  const blob = JSON.stringify({ services, domains, invoices, details, firstInvoice });
  const count = (xs: { status: string }[]) => Object.entries(xs.reduce<Record<string, number>>((a, x) => ((a[x.status] = (a[x.status] ?? 0) + 1), a), {})).map(([k, v]) => `${k}:${v}`).join(' ');
  console.log(`[${label}] cliente id=${clientId}`);
  console.log(`  GetClientsProducts → ${services.length} servicios (${count(services)}); grupos distintos: ${new Set(services.map(s => s.groupName)).size}; con servidor: ${services.filter(s => s.serverId).length}`);
  console.log(`  GetClientsDomains  → ${domains.length} dominios (${count(domains)}); con registrador en WHMCS: ${domains.filter(d => d.registrar).length}`);
  console.log(`  GetInvoices        → ${invoices.total} facturas (página: ${count(invoices.invoices)})`);
  console.log(`  GetInvoice         → ${firstInvoice ? `${firstInvoice.lines.length} líneas, ${firstInvoice.transactions.length} pagos, del cliente: ${firstInvoice.clientId === clientId}` : 'sin facturas'}`);
  console.log(`  GetClientsDetails  → estado ${details.status}, moneda ${details.currencyCode}, stats: ${details.stats ? 'sí' : 'no'}`);
  console.log(`  ¿Contraseñas en la salida del adaptador? ${/"password"|passwordhash/i.test(blob) ? 'SÍ (ERROR)' : 'no'}`);
  console.log(`  ¿Todo del mismo cliente? ${services.every(s => s.clientId === clientId) && domains.every(d => d.clientId === clientId) && invoices.invoices.every(i => i.clientId === clientId) ? 'sí' : 'NO (ERROR)'}`);
}

async function main() {
  await run('directo', false);
  if (process.env.WHMCS_CHECK_PROXY) await run('reenviador', true).catch(err => console.log('[reenviador] falló:', err instanceof Error ? err.message.slice(0, 120) : 'error'));
}
main().catch(err => {
  console.error('falló:', err instanceof Error ? err.message.slice(0, 200) : 'error');
  process.exit(1);
});
