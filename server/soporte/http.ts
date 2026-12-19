import 'server-only';
import { NextResponse } from 'next/server';
import { log } from '../log';
import { requireActionContext, UnauthenticatedError, type PanelContext } from '../panel/context';
import { assertSameOrigin } from '../security/request';
import { CrossOriginError } from '../security/origin';
import type { ActionResult } from './actions';
import { ATTACHMENT_LIMITS, type IncomingFile } from './rules';

/**
 * Utilidades de los Route Handlers del área (abrir, responder y cerrar). Se usan Route Handlers y no
 * Server Actions porque los adjuntos superan el 1 MB que admiten por defecto las Server Actions.
 *
 * Cada POST: mismo origen (CSRF) → sesión → tamaño del cuerpo → formulario → acción.
 * Con `Accept: application/json` (los formularios con JavaScript) responde JSON; sin JavaScript, el
 * formulario se envía normal y la respuesta es una redirección 303.
 */

/** Margen sobre los adjuntos para el resto de campos y la codificación multipart. */
const MAX_BODY_BYTES = ATTACHMENT_LIMITS.maxTotalBytes + 512 * 1024;

export function wantsJson(request: Request): boolean {
  return (request.headers.get('accept') ?? '').includes('application/json');
}

export type PostOutcome = ActionResult<{ redirect: string }>;

function respond(request: Request, outcome: PostOutcome, fallback: string): Response {
  if (wantsJson(request)) {
    const status = outcome.ok ? 200 : outcome.reason === 'not_found' ? 404 : outcome.reason === 'rate_limited' ? 429 : outcome.reason === 'invalid' || outcome.reason === 'closed' ? 422 : outcome.reason === 'writes_disabled' || outcome.reason === 'unavailable' ? 503 : 500;
    return NextResponse.json(outcome, { status, headers: { 'Cache-Control': 'private, no-store' } });
  }
  const target = outcome.ok ? outcome.data.redirect : `${fallback}${fallback.includes('?') ? '&' : '?'}error=${outcome.reason ?? 'error'}`;
  return NextResponse.redirect(new URL(target, request.url), 303);
}

/**
 * Envuelve un POST del área. `fallback` es la página a la que vuelve un envío sin JavaScript que falla.
 */
export async function handlePost(
  request: Request,
  fallback: string,
  run: (ctx: PanelContext, form: FormData, files: IncomingFile[]) => Promise<PostOutcome>,
): Promise<Response> {
  try {
    await assertSameOrigin();
  } catch (error) {
    if (error instanceof CrossOriginError) return NextResponse.json({ ok: false, error: 'Origen no permitido.' }, { status: 403 });
    throw error;
  }
  let ctx: PanelContext;
  try {
    ctx = await requireActionContext();
  } catch (error) {
    if (error instanceof UnauthenticatedError) {
      if (wantsJson(request)) return NextResponse.json({ ok: false, error: 'Tu sesión ha caducado. Vuelve a iniciar sesión.', reason: 'unauthenticated' }, { status: 401 });
      return NextResponse.redirect(new URL(`/iniciar-sesion/?next=${encodeURIComponent(fallback)}`, request.url), 303);
    }
    throw error;
  }
  const length = Number(request.headers.get('content-length') ?? '0');
  if (length > MAX_BODY_BYTES) {
    return respond(request, { ok: false, error: 'Los adjuntos pasan de 3 MB en total.', reason: 'invalid', fieldErrors: { attachments: 'Los adjuntos pasan de 3 MB en total.' } }, fallback);
  }
  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return respond(request, { ok: false, error: 'No hemos podido leer el formulario. Inténtalo de nuevo.', reason: 'invalid' }, fallback);
  }
  let files: IncomingFile[];
  try {
    files = await filesOf(form);
  } catch {
    return respond(request, { ok: false, error: 'Revisa los adjuntos.', reason: 'invalid', fieldErrors: { attachments: 'Los adjuntos pasan de 3 MB en total.' } }, fallback);
  }
  try {
    return respond(request, await run(ctx, form, files), fallback);
  } catch (error) {
    log.error('soporte.post_failed', { error: error instanceof Error ? error.name : 'error' });
    return respond(request, { ok: false, error: 'Ha ocurrido un error inesperado. Inténtalo de nuevo.', reason: 'error' }, fallback);
  }
}

/** Ficheros del campo `attachments`. Corta antes de leer si el total ya pasa del límite. */
async function filesOf(form: FormData): Promise<IncomingFile[]> {
  const entries = form.getAll('attachments').filter((v): v is File => typeof v === 'object' && v !== null && 'arrayBuffer' in v);
  let total = 0;
  const out: IncomingFile[] = [];
  for (const file of entries.slice(0, ATTACHMENT_LIMITS.maxFiles + 1)) {
    if (file.size === 0 && file.name === '') continue;
    total += file.size;
    if (total > ATTACHMENT_LIMITS.maxTotalBytes + ATTACHMENT_LIMITS.maxFileBytes) throw new Error('too_large');
    out.push({ name: file.name, bytes: new Uint8Array(await file.arrayBuffer()) });
  }
  return out;
}

/** Texto de un campo (o undefined). */
export function field(form: FormData, name: string): string | undefined {
  const v = form.get(name);
  return typeof v === 'string' ? v : undefined;
}
