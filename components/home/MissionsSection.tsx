// Home · misiones de Cloudy con los precios reales de WHMCS en sus planes con `pid` (content/misiones.ts).
// Componente de servidor: lee GetProducts (cada hora, como los planes de hosting) y decide al compilar si
// «Lo quiero» va a la compra de la web o al carrito de WHMCS (lib/orderLinks.ts). Si WHMCS no responde, se
// enseñan los precios escritos en el contenido.
import { livePids, misiones, withLive } from '@/content/misiones';
import { newCheckoutEnabled } from '@/lib/orderLinks';
import { annualMonthly, getPlans, isAnnualOnly } from '@/lib/whmcs';
import { Missions } from './Missions';

export async function MissionsSection() {
  const res = await getPlans(livePids(misiones.items));
  // Precio al mes: el mensual o, en el hosting web (solo se contrata al año), el anual / 12
  const prices = new Map(res.ok ? res.plans.flatMap(p => {
    const n = isAnnualOnly(p.pid) ? annualMonthly(p) : p.monthly;
    return n != null ? [[p.pid, n] as const] : [];
  }) : []);
  return <Missions items={withLive(misiones.items, prices, newCheckoutEnabled())} />;
}
