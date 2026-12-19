import 'server-only';
import { audit } from '../audit';
import { NotOwnedError, requireOwnedDomain, requireOwnedService, requireOwnedTicket } from '../guards/ownership';
import { log } from '../log';
import type { PanelContext } from '../panel/context';
import { billing } from '../providers';
import { enforceRateLimit } from '../security/limits';
import { RateLimitedError } from '../security/rate-limit';
import { departments } from './data';
import { providerErrorOf, supportCustomerMessage } from './errors';
import {
  attachmentRequest,
  fieldErrorsOf,
  isClosed,
  openTicketFormSchema,
  replyFormSchema,
  validateAttachments,
  type FieldErrors,
  type IncomingFile,
} from './rules';

/**
 * Escrituras del área «soporte»: abrir, responder y cerrar tickets, y descargar adjuntos.
 *
 * Orden de cada acción (docs/panel/areas.md):
 *   contexto (lo pasa quien llama) → guarda de propiedad → zod → límite de uso → proveedor → auditoría.
 * Nada de esto se fía de un id que no haya pasado por el guarda: el ticket, el servicio y el dominio se
 * comprueban siempre contra el cliente de la sesión.
 */

export type ActionResult<T = undefined> =
  | ({ ok: true } & (T extends undefined ? object : { data: T }))
  | { ok: false; error: string; fieldErrors?: FieldErrors; reason?: 'not_found' | 'writes_disabled' | 'unavailable' | 'rate_limited' | 'invalid' | 'closed' | 'error' };

/** Campos del formulario tal cual llegan (strings sin validar y ficheros). */
export interface OpenTicketRaw {
  departmentId: unknown;
  subject: unknown;
  message: unknown;
  priority: unknown;
  related: unknown;
  files: IncomingFile[];
}

function failure(error: unknown, action: string): Extract<ActionResult, { ok: false }> {
  if (error instanceof NotOwnedError) return { ok: false, error: 'No encontramos ese ticket en tu cuenta.', reason: 'not_found' };
  if (error instanceof RateLimitedError) return { ok: false, error: error.customerMessage, reason: 'rate_limited' };
  const provider = providerErrorOf(error);
  if (provider) {
    log.warn('soporte.action_failed', { action, detail: provider.detail });
    const reason = provider.kind === 'writes_disabled' ? 'writes_disabled' : provider.kind === 'permission_denied' || provider.kind === 'not_configured' ? 'unavailable' : 'error';
    return { ok: false, error: provider.customerMessage, reason };
  }
  log.error('soporte.action_failed', { action, error: error instanceof Error ? error.name : 'error' });
  return { ok: false, error: supportCustomerMessage(error), reason: 'error' };
}

// ─── abrir ───────────────────────────────────────────────────────────────────

export async function openTicketFor(ctx: PanelContext, raw: OpenTicketRaw): Promise<ActionResult<{ ticketId: number; tid: string }>> {
  const parsed = openTicketFormSchema.safeParse({
    departmentId: raw.departmentId,
    subject: raw.subject,
    message: raw.message,
    priority: typeof raw.priority === 'string' && raw.priority !== '' ? raw.priority : undefined,
    related: typeof raw.related === 'string' ? raw.related : undefined,
  });
  const files = validateAttachments(raw.files);
  if (!parsed.success || !files.ok) {
    const fieldErrors = parsed.success ? {} : fieldErrorsOf(parsed.error);
    if (!files.ok) fieldErrors.attachments = files.message;
    return { ok: false, error: 'Revisa los campos marcados.', fieldErrors, reason: 'invalid' };
  }
  const input = parsed.data;
  try {
    // Servicio o dominio: SIEMPRE por el guarda (el id del formulario no vale por sí solo).
    let related: { kind: 'service' | 'domain'; id: number } | undefined;
    if (input.related?.kind === 'service') related = { kind: 'service', id: (await requireOwnedService(ctx, input.related.id)).serviceId };
    else if (input.related?.kind === 'domain') related = { kind: 'domain', id: (await requireOwnedDomain(ctx, input.related.id)).domainId };

    const depts = await departments();
    if (!depts.some(d => d.departmentId === input.departmentId)) {
      return { ok: false, error: 'Revisa los campos marcados.', fieldErrors: { departmentId: 'Elige un departamento de la lista.' }, reason: 'invalid' };
    }

    await enforceRateLimit('ticket', ctx.accountId);
    const created = await billing().openTicket({
      clientId: ctx.clientId,
      departmentId: input.departmentId,
      subject: input.subject,
      message: input.message,
      priority: input.priority,
      related,
      attachments: files.files.map(f => ({ name: f.name, dataBase64: f.dataBase64 })),
    });
    await audit({
      accountId: ctx.accountId,
      whmcsClientId: ctx.clientId,
      action: 'soporte.ticket.abrir',
      targetType: 'ticket',
      targetId: created.ticketId,
      result: 'success',
      after: { departmentId: input.departmentId, priority: input.priority, related: related ?? null, attachments: files.files.length },
    });
    return { ok: true, data: created };
  } catch (error) {
    if (error instanceof NotOwnedError) {
      return { ok: false, error: 'Revisa los campos marcados.', fieldErrors: { related: 'Ese servicio no está en tu cuenta.' }, reason: 'invalid' };
    }
    const f = failure(error, 'abrir');
    if (f.reason !== 'invalid') await audit({ accountId: ctx.accountId, whmcsClientId: ctx.clientId, action: 'soporte.ticket.abrir', targetType: 'ticket', result: 'failure', detail: f.reason });
    return f;
  }
}

// ─── responder ───────────────────────────────────────────────────────────────

export async function replyToTicket(ctx: PanelContext, rawTicketId: unknown, raw: { message: unknown; files: IncomingFile[] }): Promise<ActionResult<{ ticketId: number }>> {
  try {
    const ticket = await requireOwnedTicket(ctx, rawTicketId);
    if (isClosed(ticket.status)) return { ok: false, error: 'Este ticket está cerrado. Si necesitas algo más, abre uno nuevo.', reason: 'closed' };
    const parsed = replyFormSchema.safeParse({ message: raw.message });
    const files = validateAttachments(raw.files);
    if (!parsed.success || !files.ok) {
      const fieldErrors = parsed.success ? {} : fieldErrorsOf(parsed.error);
      if (!files.ok) fieldErrors.attachments = files.message;
      return { ok: false, error: 'Revisa los campos marcados.', fieldErrors, reason: 'invalid' };
    }
    await enforceRateLimit('ticket', ctx.accountId);
    await billing().replyTicket({
      ticketId: ticket.ticketId,
      clientId: ctx.clientId,
      message: parsed.data.message,
      attachments: files.files.map(f => ({ name: f.name, dataBase64: f.dataBase64 })),
    });
    await audit({ accountId: ctx.accountId, whmcsClientId: ctx.clientId, action: 'soporte.ticket.responder', targetType: 'ticket', targetId: ticket.ticketId, result: 'success', after: { attachments: files.files.length } });
    return { ok: true, data: { ticketId: ticket.ticketId } };
  } catch (error) {
    return failure(error, 'responder');
  }
}

// ─── cerrar ──────────────────────────────────────────────────────────────────

export async function closeTicketFor(ctx: PanelContext, rawTicketId: unknown): Promise<ActionResult<{ ticketId: number }>> {
  try {
    const ticket = await requireOwnedTicket(ctx, rawTicketId);
    if (isClosed(ticket.status)) return { ok: true, data: { ticketId: ticket.ticketId } };
    await enforceRateLimit('write', ctx.accountId);
    await billing().closeTicket(ticket.ticketId);
    await audit({ accountId: ctx.accountId, whmcsClientId: ctx.clientId, action: 'soporte.ticket.cerrar', targetType: 'ticket', targetId: ticket.ticketId, result: 'success', before: { status: ticket.status }, after: { status: 'Closed' } });
    return { ok: true, data: { ticketId: ticket.ticketId } };
  } catch (error) {
    return failure(error, 'cerrar');
  }
}

// ─── adjuntos ────────────────────────────────────────────────────────────────

export interface AttachmentFile {
  filename: string;
  bytes: Uint8Array;
}

/**
 * Descarga de un adjunto. Además del guarda del ticket, el mensaje (`replyId`) y el índice deben ser
 * de ESE ticket: el id de una respuesta no depende del ticket en WHMCS y si no se comprobara, con un
 * ticket propio se podría pedir el adjunto de una respuesta ajena.
 */
export async function attachmentFor(ctx: PanelContext, rawTicketId: unknown, rawReplyId: unknown, rawIndex: unknown): Promise<ActionResult<AttachmentFile>> {
  try {
    const ticket = await requireOwnedTicket(ctx, rawTicketId);
    const replyId = toIndex(rawReplyId);
    const index = toIndex(rawIndex);
    const request = replyId === null || index === null ? null : attachmentRequest(ticket.ticketId, ticket.messages, replyId, index);
    if (!request) {
      await audit({ accountId: ctx.accountId, whmcsClientId: ctx.clientId, action: 'security.ownership_denied', targetType: 'ticket_attachment', targetId: `${ticket.ticketId}:${String(rawReplyId).slice(0, 12)}:${String(rawIndex).slice(0, 4)}`, result: 'denied' });
      return { ok: false, error: 'No encontramos ese archivo.', reason: 'not_found' };
    }
    const file = await billing().getTicketAttachment({ ticketId: request.ticketId, replyId: request.replyId, type: request.type, index: request.index });
    return { ok: true, data: { filename: file.filename || request.filename, bytes: new Uint8Array(Buffer.from(file.dataBase64, 'base64')) } };
  } catch (error) {
    return failure(error, 'adjunto');
  }
}

/** Entero ≥ 0 (los índices y el `replyid` 0 del primer mensaje en WHMCS). */
function toIndex(raw: unknown): number | null {
  const s = typeof raw === 'number' ? String(raw) : typeof raw === 'string' ? raw.trim() : '';
  if (!/^\d{1,10}$/.test(s)) return null;
  const n = Number(s);
  return n <= 2_147_483_647 ? n : null;
}
