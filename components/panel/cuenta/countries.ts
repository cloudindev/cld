import { COUNTRY_CODES } from '@/server/cuenta/schemas';

/** Países del formulario con su nombre en español. Si el del cliente no está en la lista, se añade. */
export function countryOptions(current?: string | null): { code: string; name: string }[] {
  const names = new Intl.DisplayNames(['es'], { type: 'region' });
  const codes: string[] = [...COUNTRY_CODES];
  const cur = (current ?? '').toUpperCase();
  if (/^[A-Z]{2}$/.test(cur) && !codes.includes(cur)) codes.push(cur);
  const [first, ...rest] = codes.map(code => ({ code, name: names.of(code) ?? code }));
  return [first!, ...rest.sort((a, b) => a.name.localeCompare(b.name, 'es'))];
}
