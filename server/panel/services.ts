import 'server-only';
import { cache } from 'react';
import { billing } from '../providers';
import type { Service } from '../providers/billing/types';
import { classifyProduct, type Classification } from './classify';

/**
 * Servicios del cliente ya clasificados en universos. Usa el catálogo (GetProducts) para conocer el tipo
 * y el módulo de cada producto; si el catálogo falla, clasifica solo por nombre y grupo.
 * Las áreas filtran de aquí: `servicesIn(ctx.clientId, 'bare-metal', 'vps')`.
 */

export interface ClassifiedService extends Service {
  classification: Classification;
}

const catalog = cache(async () => {
  try {
    const products = await billing().listProducts();
    return new Map(products.map(p => [p.pid, p]));
  } catch {
    return new Map<number, { type: string; module: string | null }>();
  }
});

export const classifiedServices = cache(async (clientId: number): Promise<ClassifiedService[]> => {
  const [services, products] = await Promise.all([billing().listServices(clientId), catalog()]);
  return services.map(s => {
    const p = products.get(s.pid);
    return { ...s, classification: classifyProduct({ productName: s.productName, groupName: s.groupName, type: p?.type ?? null, module: p?.module ?? null, hasServer: s.serverId !== null }) };
  });
});

/**
 * Servicios que se enseñan en las listas del panel: en vigor, suspendidos o pendientes de alta. Los
 * cancelados, terminados, completados o con fraude no aparecen en ninguna vista de productos (decisión del
 * cliente, 2026-12-21); su ficha sigue abriéndose si alguien tiene el enlace, y sus facturas siguen en Facturas.
 */
const CURRENT_SERVICE_STATUSES: ReadonlySet<string> = new Set(['Active', 'Suspended', 'Pending']);

export function isCurrentService(service: { status: string }): boolean {
  return CURRENT_SERVICE_STATUSES.has(service.status);
}

export async function servicesIn(clientId: number, universe: Classification['universe'], section?: Classification['section']): Promise<ClassifiedService[]> {
  return (await classifiedServices(clientId)).filter(s => s.classification.universe === universe && (!section || s.classification.section === section));
}
