import { NextResponse, type NextRequest } from 'next/server';
import { audit } from '@/server/audit';
import { NotOwnedError, requireOwnedInvoice } from '@/server/guards/ownership';
import { panelContext } from '@/server/panel/context';
import { billing } from '@/server/providers';
import { isProviderError } from '@/server/providers/errors';
import { assertSameOrigin } from '@/server/security/request';
import { CrossOriginError } from '@/server/security/origin';
import { enforceRateLimit } from '@/server/security/limits';
import { RateLimitedError } from '@/server/security/rate-limit';

// POST /panel/facturas/<id>/whmcs/ · ÚLTIMO RECURSO para pagar: acceso de un solo uso (CreateSsoToken) a la
// factura en el área de cliente de WHMCS (`viewinvoice.php`), con todas las pasarelas de WHMCS. Solo POST y
// desde la propia web (CSRF). Si no se puede, vuelve a la factura con un aviso. Área «cuenta».
export const dynamic = 'force-dynamic';

function back(request: NextRequest, id: string, aviso: string) {
  return NextResponse.redirect(new URL(`/panel/facturas/${encodeURIComponent(id)}/?aviso=${aviso}`, request.url), 303);
}

export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  try {
    await assertSameOrigin();
  } catch (error) {
    if (error instanceof CrossOriginError) return new NextResponse('Origen no permitido', { status: 403 });
    throw error;
  }
  const ctx = await panelContext();
  if (!ctx) return NextResponse.redirect(new URL('/iniciar-sesion/', request.url), 303);
  let invoiceId: number;
  try {
    invoiceId = (await requireOwnedInvoice(ctx, id)).invoiceId;
    await enforceRateLimit('payment', ctx.accountId);
  } catch (error) {
    if (error instanceof NotOwnedError) return new NextResponse('No encontrado', { status: 404 });
    if (error instanceof RateLimitedError) return back(request, id, 'limite');
    throw error;
  }
  // En la demo no se sale a WHMCS: el simulado daría un enlace falso.
  if (billing().source === 'mock') return back(request, id, 'demo');
  try {
    const { redirectUrl } = await billing().createSsoToken({ clientId: ctx.clientId, userId: ctx.whmcsUserId ?? undefined, destination: 'sso:custom_redirect', redirectPath: `viewinvoice.php?id=${invoiceId}` });
    await audit({ accountId: ctx.accountId, whmcsClientId: ctx.clientId, action: 'factura.pago.whmcs_sso', targetType: 'invoice', targetId: invoiceId, result: 'success' });
    return NextResponse.redirect(redirectUrl, { status: 303, headers: { 'cache-control': 'no-store' } });
  } catch (error) {
    if (!isProviderError(error)) throw error;
    await audit({ accountId: ctx.accountId, whmcsClientId: ctx.clientId, action: 'factura.pago.whmcs_sso', targetType: 'invoice', targetId: invoiceId, result: 'skipped', detail: error.detail });
    return back(request, id, 'whmcs-no-disponible');
  }
}
