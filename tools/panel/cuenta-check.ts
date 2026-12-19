// Comprobación de SOLO LECTURA del área «cuenta» contra el WHMCS real (2026-12-19). Para UN cliente real con
// facturas: lista y filtros de facturas, detalle, opciones de pago, copia imprimible, validación de sus datos
// de facturación y qué lecturas del área deja hacer hoy la credencial. No imprime datos personales: solo
// recuentos, estados, nombres de campo y tipos de error.
// Uso: npx tsx tools/panel/cuenta-check.ts   (directo; la IP local debe estar en la lista blanca de WHMCS)
import { config } from 'dotenv';
import { HttpBilling } from '../../server/providers/billing/http';
import { isProviderError } from '../../server/providers/errors';
import { invoiceListView, isOpenInvoice, paymentOptions } from '../../server/cuenta/invoices';
import { printableInvoiceHtml } from '../../server/cuenta/printable';
import { billingDetailsSchema, fieldErrorsOf } from '../../server/cuenta/schemas';

config({ path: '.env.local', quiet: true });

async function main() {
  const e = process.env;
  if (!e.WHMCS_API_URL || !e.WHMCS_IDENTIFIER || !e.WHMCS_SECRET) throw new Error('faltan las variables de WHMCS');
  const b = new HttpBilling({ apiUrl: e.WHMCS_API_URL, identifier: e.WHMCS_IDENTIFIER, secret: e.WHMCS_SECRET, writeEnabled: false });
  // Un cliente con facturas: el de la primera factura pendiente (o la más reciente). Solo se usa su id.
  const raw = await fetch(e.WHMCS_API_URL, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ action: 'GetInvoices', responsetype: 'json', identifier: e.WHMCS_IDENTIFIER, secret: e.WHMCS_SECRET, limitnum: '25', status: 'Unpaid' }),
  }).then(r => r.json() as Promise<{ invoices?: { invoice?: { userid: number }[] } }>);
  const clientId = Number(raw.invoices?.invoice?.[0]?.userid);
  if (!clientId) throw new Error('no hay facturas pendientes para elegir cliente');

  const all = (await b.listInvoices(clientId, { limit: 250 })).invoices;
  const view = invoiceListView(all, { estado: 'todas', p: 1 });
  console.log(`cliente id=${clientId}`);
  console.log(`  facturas: ${view.counts.todas} (pendientes ${view.counts.pendientes}, pagadas ${view.counts.pagadas}, canceladas ${view.counts.canceladas}); años ${view.years.join(',')}; páginas ${view.pages}`);
  console.log(`  ¿Todas del cliente? ${all.every(i => i.clientId === clientId) ? 'sí' : 'NO (ERROR)'}`);
  const target = all.find(isOpenInvoice) ?? all[0];
  if (target) {
    const inv = await b.getInvoice(target.invoiceId);
    if (inv) {
      const o = paymentOptions(inv, { creditCents: 0, payMethods: [], gateways: [], card: 'off', bankTransfer: null });
      console.log(`  detalle: ${inv.lines.length} líneas, ${inv.transactions.length} pagos, pendiente>0: ${inv.balanceCents > 0}; opciones: pagable=${o.payable} transferencia=${o.bankTransfer.available} domiciliación=${!!o.directDebit}`);
      const html = printableInvoiceHtml(inv, null);
      console.log(`  copia imprimible: ${html.length} caracteres, ¿algún <script> salvo el botón? ${/<script/i.test(html) ? 'SÍ (ERROR)' : 'no'}`);
    }
  }
  const c = await b.getClientDetails(clientId);
  const parsed = billingDetailsSchema.safeParse({ firstName: c.firstName, lastName: c.lastName, companyName: c.companyName ?? '', taxId: c.taxId ?? '', address1: c.address1, address2: c.address2 ?? '', city: c.city, state: c.state, postcode: c.postcode, country: c.country || 'ES', phone: c.phoneNumber ?? '' });
  console.log(`  datos de facturación actuales: ${parsed.success ? 'válidos para el formulario' : `campos a corregir: ${Object.keys(fieldErrorsOf(parsed.error)).join(', ')}`}`);
  const probes: [string, () => Promise<unknown>][] = [
    ['GetPayMethods', () => b.listPayMethods(clientId)],
    ['GetContacts', () => b.listContacts(clientId)],
    ['GetOrders', () => b.listOrders(clientId, { limit: 5 })],
    ['GetCredits', () => b.listCredits(clientId)],
    ['GetTransactions', () => b.listTransactions(clientId)],
    ['GetPaymentMethods', () => b.listPaymentGateways()],
  ];
  for (const [name, fn] of probes) {
    const r = await fn().then(() => 'permitido', (err: unknown) => (isProviderError(err) ? err.kind : 'error'));
    console.log(`  ${name}: ${r}`);
  }
}
main().catch(err => {
  console.error('falló:', err instanceof Error ? err.message.slice(0, 200) : 'error');
  process.exit(1);
});
