'use server';
import { runDomainOp, type DomainActionResult } from '@/server/dominios/mutations';
import { requireActionContext } from '@/server/panel/context';

/**
 * Server Action única del área «dominios» (Next ya exige Origin = Host en las Server Actions).
 * `op` y `domain` llegan del formulario y los valida `runDomainOp`: guarda de propiedad, zod,
 * re-autenticación, límites y auditoría (server/dominios/mutations.ts).
 */
export async function domainAction(_prev: DomainActionResult | null, form: FormData): Promise<DomainActionResult> {
  let ctx;
  try {
    ctx = await requireActionContext();
  } catch {
    return { ok: false, code: 'error', error: 'Tu sesión ha caducado. Vuelve a iniciar sesión.' };
  }
  const op = form.get('op');
  const domain = form.get('domain');
  // Sin revalidatePath ni router.refresh(): en `next start` el refresco suave del panel se quedaba colgado a
  // veces (también en páginas de la base); el formulario recarga la página con un aviso (DomainFlash).
  // Ver docs/panel/decisions.md (2026-12-19 · Dominios).
  return runDomainOp(ctx, op, domain, formToInput(form));
}

/** FormData → objeto: `nameservers` admite varios valores y `contact.x` se anida en `contact`. */
function formToInput(form: FormData): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  const contact: Record<string, string> = {};
  for (const [key, value] of form.entries()) {
    if (typeof value !== 'string' || key === 'op' || key === 'domain' || key.startsWith('$ACTION')) continue;
    if (key === 'nameservers') out.nameservers = form.getAll('nameservers').filter((v): v is string => typeof v === 'string');
    else if (key.startsWith('contact.')) contact[key.slice(8)] = value;
    else out[key] = value;
  }
  if (Object.keys(contact).length > 0) out.contact = contact;
  return out;
}
