import type { Metadata } from 'next';
import { CheckoutPlaceholder } from '../CheckoutPlaceholder';

export const metadata: Metadata = { title: { absolute: 'Revisión y pago | Cloudin' }, robots: { index: false, follow: false } };
// La compra es dinámica (carrito por cookie y sesión); el marcador ya lo declara.
export const dynamic = 'force-dynamic';

// /comprar/revision/ · paso 3 de la compra. Marcador del área «compra» (docs/panel/areas.md).
export default function Page() {
  return <CheckoutPlaceholder step={3} title="Revisión y pago" text="Revisa el pedido, el total con IVA y elige cómo pagar." />;
}
