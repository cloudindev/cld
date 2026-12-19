import type { Metadata } from 'next';
import { CheckoutPlaceholder } from './CheckoutPlaceholder';

export const metadata: Metadata = { title: { absolute: 'Elige tu producto | Cloudin' }, robots: { index: false, follow: false } };
// La compra es dinámica (carrito por cookie y sesión); el marcador ya lo declara.
export const dynamic = 'force-dynamic';

// /comprar/ · paso 0 de la compra. Marcador del área «compra» (docs/panel/areas.md).
export default function Page() {
  return <CheckoutPlaceholder step={0} title="Elige tu producto" text="Hosting, VPS o dominio: elige el plan y el periodo de pago." />;
}
