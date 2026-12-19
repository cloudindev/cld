import { NextResponse } from 'next/server';
import { whmcsDomainCart } from '@/lib/orderLinks';
import { checkoutBrowseEnabled } from '@/server/compra/data';
import { cleanQuery, saveDomainQuery } from '@/server/compra/search';
import { CrossOriginError } from '@/server/security/origin';
import { assertSameOrigin } from '@/server/security/request';

// POST /comprar/buscar/ · destino de los buscadores de dominio de la web (campo `query`, como el formulario
// de WHMCS). Guarda la búsqueda en una cookie corta y lleva a /comprar/dominio/ (303). Si la compra de la
// web está apagada, manda al carrito de dominios de WHMCS con la misma búsqueda. NOTAS.md, punto «Compra en la web».
export async function POST(request: Request) {
  try {
    await assertSameOrigin();
  } catch (error) {
    if (error instanceof CrossOriginError) return NextResponse.json({ error: 'origen no permitido' }, { status: 403 });
    throw error;
  }
  let query = '';
  let transfer = false;
  try {
    const form = await request.formData();
    query = cleanQuery(form.get('query') ?? form.get('q'));
    transfer = form.get('tipo') === 'transferir';
  } catch {
    // Cuerpo no válido: se busca vacío.
  }
  if (!checkoutBrowseEnabled()) return NextResponse.redirect(whmcsDomainCart(query || undefined), { status: 303 });
  await saveDomainQuery(query);
  return NextResponse.redirect(new URL(transfer ? '/comprar/dominio/?tipo=transferir' : '/comprar/dominio/', request.url), { status: 303 });
}

export function GET(request: Request) {
  return NextResponse.redirect(new URL('/comprar/dominio/', request.url), { status: 303 });
}
