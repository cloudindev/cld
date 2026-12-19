import { formatDate, formatMoney } from '../../lib/panel/format';
import { statusInfo } from '../../lib/panel/status';
import type { ClientDetails, InvoiceDetail } from '../providers/billing/types';

/**
 * Copia imprimible de una factura (HTML autónomo; «Guardar como PDF» desde el navegador). Se usa cuando no
 * se puede abrir el PDF original de WHMCS (sin permiso `CreateSsoToken`, interruptor apagado o modo demo).
 * Todos los datos salen de WHMCS (`GetInvoice`, `GetClientsDetails`) y se escapan uno a uno. Puro: probado
 * en printable.test.ts.
 */

/** Emisor: datos públicos del aviso legal de la web (content/seo.json, /aviso-legal/). */
export const ISSUER = {
  name: 'Cloudin Hosting S.L.',
  taxId: 'B-56282924',
  address: 'C/ La Lila, 5 – 1º · 33002 Oviedo (Asturias) · España',
  web: 'cloudin.pro',
} as const;

export function escapeHtml(value: string | number | null | undefined): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function printableInvoiceHtml(invoice: InvoiceDetail, client: Pick<ClientDetails, 'firstName' | 'lastName' | 'companyName' | 'address1' | 'address2' | 'city' | 'state' | 'postcode' | 'country' | 'taxId'> | null): string {
  const e = escapeHtml;
  const cur = invoice.currencyCode ?? 'EUR';
  const number = invoice.invoiceNumber ?? `#${invoice.invoiceId}`;
  const billTo = client
    ? [client.companyName, `${client.firstName} ${client.lastName}`.trim(), client.taxId ? `NIF: ${client.taxId}` : null, client.address1, client.address2, `${client.postcode} ${client.city} (${client.state})`, client.country]
        .filter(Boolean)
        .map(l => `<div>${e(l)}</div>`)
        .join('')
    : '<div>—</div>';
  const lines = invoice.lines.map(l => `<tr><td>${e(l.description).replace(/\n/g, '<br>')}</td><td class="r">${e(formatMoney(l.amountCents, cur))}</td></tr>`).join('');
  const payments = invoice.transactions.length
    ? `<h2>Pagos</h2><table><thead><tr><th>Fecha</th><th>Forma de pago</th><th>Referencia</th><th class="r">Importe</th></tr></thead><tbody>${invoice.transactions
        .map(t => `<tr><td>${e(formatDate(t.date))}</td><td>${e(t.gateway)}</td><td>${e(t.transactionId)}</td><td class="r">${e(formatMoney(t.amountCents, cur))}</td></tr>`)
        .join('')}</tbody></table>`
    : '';
  return `<!DOCTYPE html>
<html lang="es"><head><meta charset="utf-8"><meta name="robots" content="noindex,nofollow"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Factura ${e(number)} · Cloudin</title>
<style>
*{box-sizing:border-box}body{margin:0;padding:32px;font:14px/1.5 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;color:#1c2b39;background:#f4f7fa}
.page{max-width:820px;margin:0 auto;padding:40px;background:#fff;border:1px solid #e1e8ef;border-radius:12px}
header{display:flex;flex-wrap:wrap;justify-content:space-between;gap:24px;margin-bottom:32px}
h1{margin:0;font-size:26px;color:#01213a}h2{margin:28px 0 8px;font-size:15px;color:#01213a}
.muted{color:#5a6b7c}.r{text-align:right}.badge{display:inline-block;padding:2px 10px;border-radius:999px;background:#edf1f5;font-weight:600;font-size:12px}
.cols{display:grid;grid-template-columns:1fr 1fr;gap:24px}table{width:100%;border-collapse:collapse;margin-top:8px}
th,td{padding:8px 10px;border-bottom:1px solid #e1e8ef;vertical-align:top;overflow-wrap:anywhere}th{text-align:left;font-size:12px;text-transform:uppercase;color:#5a6b7c}
.totals{margin-left:auto;max-width:320px}.totals td{border:0;padding:4px 10px}.totals .grand td{font-weight:700;font-size:16px;border-top:2px solid #01213a}
.note{margin-top:28px;font-size:12px;color:#5a6b7c}.bar{max-width:820px;margin:0 auto 16px;display:flex;gap:8px;justify-content:flex-end}
button,a.btn{font:inherit;padding:8px 16px;border-radius:8px;border:1px solid #c9d4df;background:#fff;color:#01213a;cursor:pointer;text-decoration:none}
button{background:#01213a;color:#fff;border-color:#01213a}
@media (max-width:600px){body{padding:12px}.page{padding:20px}.cols{grid-template-columns:1fr}}
@media print{body{background:#fff;padding:0}.page{border:0;padding:0}.bar{display:none}}
</style></head><body>
<div class="bar"><a class="btn" href="/panel/facturas/${invoice.invoiceId}/">Volver a la factura</a><button type="button" onclick="window.print()">Imprimir o guardar en PDF</button></div>
<main class="page">
<header><div><h1>Factura ${e(number)}</h1><div class="muted">Fecha: ${e(formatDate(invoice.date))} · Vencimiento: ${e(formatDate(invoice.dueDate))}</div>
<div style="margin-top:8px"><span class="badge">${e(statusInfo(invoice.status).label)}</span></div></div>
<div class="r"><strong>${e(ISSUER.name)}</strong><div>NIF: ${e(ISSUER.taxId)}</div><div class="muted">${e(ISSUER.address)}</div><div class="muted">${e(ISSUER.web)}</div></div></header>
<div class="cols"><section><h2>Facturar a</h2>${billTo}</section><section><h2>Datos</h2><div>Forma de pago: ${e(invoice.paymentMethod ?? '—')}</div>${invoice.datePaid ? `<div>Pagada el ${e(formatDate(invoice.datePaid))}</div>` : ''}</section></div>
<h2>Conceptos</h2><table><thead><tr><th>Descripción</th><th class="r">Importe</th></tr></thead><tbody>${lines}</tbody></table>
<table class="totals"><tbody>
<tr><td>Base imponible</td><td class="r">${e(formatMoney(invoice.subtotalCents, cur))}</td></tr>
<tr><td>Impuestos</td><td class="r">${e(formatMoney(invoice.taxCents, cur))}</td></tr>
${invoice.creditCents > 0 ? `<tr><td>Saldo aplicado</td><td class="r">−${e(formatMoney(invoice.creditCents, cur))}</td></tr>` : ''}
<tr class="grand"><td>Total</td><td class="r">${e(formatMoney(invoice.totalCents, cur))}</td></tr>
<tr><td>Pendiente</td><td class="r">${e(formatMoney(invoice.balanceCents, cur))}</td></tr>
</tbody></table>
${payments}
<p class="note">Copia de la factura generada desde el panel de cliente de Cloudin con los datos de nuestro sistema de facturación. Si necesitas el original firmado, pídelo desde Soporte › Facturación.</p>
</main></body></html>`;
}
