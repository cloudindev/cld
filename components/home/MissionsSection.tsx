// Home · misiones de Cloudy con los precios reales de WHMCS en sus planes con `pid` (content/misiones.ts).
// Componente de servidor: lee GetProducts (cada hora, como los planes de hosting) y decide al compilar si
// «Lo quiero» va a la compra de la web o al carrito de WHMCS (lib/orderLinks.ts). Si WHMCS no responde, se
// enseñan los precios escritos en el contenido.
import { livePids, misiones, withLive } from '@/content/misiones';
import { newCheckoutEnabled } from '@/lib/orderLinks';
import { getPlans } from '@/lib/whmcs';
import { Missions } from './Missions';

export async function MissionsSection() {
  const res = await getPlans(livePids(misiones.items));
  const prices = new Map(res.ok ? res.plans.flatMap(p => (p.monthly != null ? [[p.pid, p.monthly] as const] : [])) : []);
  return <Missions items={withLive(misiones.items, prices, newCheckoutEnabled())} />;
}
