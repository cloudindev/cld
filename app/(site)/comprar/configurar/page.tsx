import type { Metadata } from 'next';
import { CheckoutPlaceholder } from '../CheckoutPlaceholder';

export const metadata: Metadata = { title: { absolute: 'Configura tu servicio | Cloudin' }, robots: { index: false, follow: false } };
// La compra es dinámica (carrito por cookie y sesión); el marcador ya lo declara.
export const dynamic = 'force-dynamic';

// /comprar/configurar/ · paso 1 de la compra. Marcador del área «compra» (docs/panel/areas.md).
export default function Page() {
  return <CheckoutPlaceholder step={1} title="Configura tu servicio" text="Dominio, sistema y opciones del producto." />;
}
