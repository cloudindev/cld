import { NextResponse, type NextRequest } from 'next/server';
import { audit } from '@/server/audit';
import { NotOwnedError, requireOwnedInvoice } from '@/server/guards/ownership';
import { panelContext } from '@/server/panel/context';
import { billing } from '@/server/providers';
import { isProviderError } from '@/server/providers/errors';
import { printableInvoiceHtml } from '@/server/cuenta/printable';
import { isVisibleInvoice } from '@/server/cuenta/invoices';

// GET /panel/facturas/<id>/pdf/ · PDF de la factura. Sesión → guarda de propiedad → (1) con el WHMCS real y
// el permiso CreateSsoToken, acceso de un solo uso al PDF original (`dl.php?type=i&id=`); (2) si no se
// puede (permiso, interruptor o modo demo), copia imprimible con los datos de GetInvoice. Área «cuenta».
export const dynamic = 'force-dynamic';

const HEADERS = {
  'cache-control': 'no-store',
  'x-robots-tag': 'noindex, nofollow',
  'x-frame-options': 'DENY',
  'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; form-action 'none'; base-uri 'none'",
} as const;

export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const ctx = await panelContext();
  if (!ctx) return NextResponse.redirect(new URL(`/iniciar-sesion/?next=${encodeURIComponent(`/panel/facturas/${encodeURIComponent(id)}/`)}`, request.url));
  let invoice;
  try {
    invoice = await requireOwnedInvoice(ctx, id);
  } catch (error) {
    if (error instanceof NotOwnedError) return new NextResponse('No encontrado', { status: 404, headers: HEADERS });
    throw error;
  }
  if (!isVisibleInvoice(invoice)) return new NextResponse('No encontrado', { status: 404, headers: HEADERS });

  if (billing().source === 'whmcs' && request.nextUrl.searchParams.get('copia') !== '1') {
    try {
      const { redirectUrl } = await billing().createSsoToken({ clientId: ctx.clientId, userId: ctx.whmcsUserId ?? undefined, destination: 'sso:custom_redirect', redirectPath: `dl.php?type=i&id=${invoice.invoiceId}` });
      await audit({ accountId: ctx.accountId, whmcsClientId: ctx.clientId, action: 'factura.pdf.sso', targetType: 'invoice', targetId: invoice.invoiceId, result: 'success' });
      return NextResponse.redirect(redirectUrl, { status: 302, headers: { 'cache-control': 'no-store' } });
    } catch (error) {
      // Sin permiso o con el interruptor apagado: se sigue con la copia imprimible.
      if (!isProviderError(error)) throw error;
    }
  }

  const client = await billing().getClientDetails(ctx.clientId).catch(() => null);
  return new NextResponse(printableInvoiceHtml(invoice, client), { status: 200, headers: { ...HEADERS, 'content-type': 'text/html; charset=utf-8' } });
}
