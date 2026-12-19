import type { Metadata } from 'next';
import { CheckoutPlaceholder } from '../CheckoutPlaceholder';

export const metadata: Metadata = { title: { absolute: '¡Pedido recibido! | Cloudin' }, robots: { index: false, follow: false } };
// La compra es dinámica (carrito por cookie y sesión); el marcador ya lo declara.
export const dynamic = 'force-dynamic';

// /comprar/confirmacion/ · paso 4 de la compra. Marcador del área «compra» (docs/panel/areas.md).
export default function Page() {
  return <CheckoutPlaceholder step={4} title="¡Pedido recibido!" text="Te hemos enviado la factura y te avisaremos cuando el servicio esté activo." />;
}
