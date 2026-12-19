import type { Metadata } from 'next';
import { CheckoutPlaceholder } from '../CheckoutPlaceholder';

export const metadata: Metadata = { title: { absolute: 'Tu cuenta | Cloudin' }, robots: { index: false, follow: false } };
// La compra es dinámica (carrito por cookie y sesión); el marcador ya lo declara.
export const dynamic = 'force-dynamic';

// /comprar/cuenta/ · paso 2 de la compra. Marcador del área «compra» (docs/panel/areas.md).
export default function Page() {
  return <CheckoutPlaceholder step={2} title="Tu cuenta" text="Inicia sesión o crea tu cuenta para continuar." />;
}
