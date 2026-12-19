import { z } from 'zod';
import type { SupportDepartment, TicketMessage, TicketSummary } from '../providers/billing/types';
import { ATTACHMENT_HELP, ATTACHMENT_LIMITS, extensionOf, MESSAGE_MAX, MESSAGE_MIN, SUBJECT_MAX } from './limits';

export * from './limits';

/**
 * Reglas puras del área «soporte» (sin E/S): filtros de la lista, departamentos, entradas de los
 * formularios, adjuntos y la forma segura de pintar un mensaje. Probadas en rules.test.ts.
 */

// ─── filtros de la lista ─────────────────────────────────────────────────────

export const TICKET_FILTERS = ['todos', 'abiertos', 'respondidos', 'cerrados'] as const;
export type TicketFilter = (typeof TICKET_FILTERS)[number];

export const FILTER_LABEL: Record<TicketFilter, string> = {
  todos: 'Todos',
  abiertos: 'Abiertos',
  respondidos: 'Respondidos',
  cerrados: 'Cerrados',
};

export function parseFilter(raw: unknown): TicketFilter {
  const value = Array.isArray(raw) ? raw[0] : raw;
  return (TICKET_FILTERS as readonly unknown[]).includes(value) ? (value as TicketFilter) : 'todos';
}

/**
 * Grupo de un estado de WHMCS:
 *  - `respondidos`: «Answered», Cloudin ha contestado y espera al cliente;
 *  - `cerrados`: «Closed»;
 *  - `abiertos`: el resto (Open, Customer-Reply, In Progress, On Hold y estados propios), pendientes de Cloudin.
 */
export function filterOfStatus(status: string): Exclude<TicketFilter, 'todos'> {
  const s = status.trim().toLowerCase();
  if (s === 'answered') return 'respondidos';
  if (s === 'closed') return 'cerrados';
  return 'abiertos';
}

export function isClosed(status: string): boolean {
  return filterOfStatus(status) === 'cerrados';
}

export type FilterCounts = Record<TicketFilter, number>;

export function countByFilter(tickets: readonly Pick<TicketSummary, 'status'>[]): FilterCounts {
  const counts: FilterCounts = { todos: tickets.length, abiertos: 0, respondidos: 0, cerrados: 0 };
  for (const t of tickets) counts[filterOfStatus(t.status)] += 1;
  return counts;
}

/** Los que esperan al cliente primero, luego por última actividad (más reciente arriba). */
export function sortTickets<T extends Pick<TicketSummary, 'status' | 'lastReply' | 'date' | 'ticketId'>>(tickets: readonly T[]): T[] {
  const rank = (t: T) => ({ respondidos: 0, abiertos: 1, cerrados: 2 })[filterOfStatus(t.status)];
  const when = (t: T) => t.lastReply ?? t.date ?? '';
  return [...tickets].sort((a, b) => rank(a) - rank(b) || when(b).localeCompare(when(a)) || b.ticketId - a.ticketId);
}

export function applyFilter<T extends Pick<TicketSummary, 'status'>>(tickets: readonly T[], filter: TicketFilter): T[] {
  return filter === 'todos' ? [...tickets] : tickets.filter(t => filterOfStatus(t.status) === filter);
}

// ─── departamentos ───────────────────────────────────────────────────────────

export const DEPARTMENT_KEYS = ['tecnico', 'facturacion', 'comercial'] as const;
export type DepartmentKey = (typeof DEPARTMENT_KEYS)[number];

function normalize(s: string): string {
  return s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
}

/** Clave corta (`?departamento=`) de un departamento de WHMCS según su nombre. */
export function departmentKeyOf(name: string): DepartmentKey | null {
  const n = normalize(name);
  if (/factura|administra|cobro|pago|billing/.test(n)) return 'facturacion';
  if (/comercial|venta|sales|presupuesto/.test(n)) return 'comercial';
  if (/tecnic|soporte|support|incidencia/.test(n)) return 'tecnico';
  return null;
}

/** Id del departamento para una clave, o null si no hay ninguno con ese nombre. */
export function departmentIdForKey(departments: readonly SupportDepartment[], key: unknown): number | null {
  if (typeof key !== 'string') return null;
  return departments.find(d => departmentKeyOf(d.name) === key)?.departmentId ?? null;
}

/**
 * `GetSupportDepartments` con `ignore_dept_assignments` devuelve TODOS los departamentos, también los
 * ocultos al cliente (WHMCS no dice cuáles son). Con SUPPORT_DEPARTMENT_IDS (lista de ids separada por
 * comas) solo se ofrecen esos. Sin la variable se ofrecen todos.
 */
export function visibleDepartments(departments: readonly SupportDepartment[], allowList: string | undefined): SupportDepartment[] {
  const ids = (allowList ?? '')
    .split(',')
    .map(x => Number(x.trim()))
    .filter(n => Number.isInteger(n) && n > 0);
  return ids.length === 0 ? [...departments] : departments.filter(d => ids.includes(d.departmentId));
}

// ─── servicio o dominio relacionado ──────────────────────────────────────────

export type RelatedRef = { kind: 'service' | 'domain'; id: number };

/** `service:5101` / `domain:8101` → referencia; lo demás → null. */
export function parseRelatedValue(raw: unknown): RelatedRef | null {
  if (typeof raw !== 'string') return null;
  const m = /^(service|domain):([1-9]\d{0,9})$/.exec(raw.trim());
  if (!m) return null;
  const id = Number(m[2]);
  return id <= 2_147_483_647 ? { kind: m[1] as RelatedRef['kind'], id } : null;
}

export function relatedValue(ref: RelatedRef): string {
  return `${ref.kind}:${ref.id}`;
}

// ─── precarga de «Abrir un ticket» ───────────────────────────────────────────

type SearchParams = Record<string, string | string[] | undefined>;

function first(params: SearchParams, ...keys: string[]): string | undefined {
  for (const key of keys) {
    const v = params[key];
    const value = Array.isArray(v) ? v[0] : v;
    if (typeof value === 'string' && value.trim() !== '') return value.trim();
  }
  return undefined;
}

export interface RawPrefill {
  /** Sin validar: el guarda de propiedad decide si se usa. */
  serviceId?: string;
  domainId?: string;
  subject?: string;
  department?: DepartmentKey;
}

/**
 * Lee `?servicio=`, `?dominio=`, `?asunto=` y `?departamento=` (los que genera `openTicketHref`), y
 * también `?service=`, `?domain=` y `?subject=`. El asunto se limpia (sin saltos ni controles) y se corta.
 */
export function readPrefill(params: SearchParams): RawPrefill {
  const department = first(params, 'departamento', 'department');
  const subject = first(params, 'asunto', 'subject');
  return {
    serviceId: first(params, 'servicio', 'service'),
    domainId: first(params, 'dominio', 'domain'),
    subject: subject ? cleanSubject(subject).slice(0, SUBJECT_MAX) || undefined : undefined,
    department: (DEPARTMENT_KEYS as readonly string[]).includes(department ?? '') ? (department as DepartmentKey) : undefined,
  };
}

// ─── entradas de los formularios ─────────────────────────────────────────────


const CONTROL_CHARS = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g;

export function cleanSubject(s: string): string {
  return s.replace(CONTROL_CHARS, '').replace(/[\r\n\t]+/g, ' ').replace(/\s{2,}/g, ' ').trim();
}

export function cleanMessage(s: string): string {
  return s.replace(/\r\n?/g, '\n').replace(CONTROL_CHARS, '').trim();
}

const messageField = z
  .string({ required_error: 'Escribe el mensaje.', invalid_type_error: 'Escribe el mensaje.' })
  .transform(cleanMessage)
  .pipe(
    z
      .string()
      .min(MESSAGE_MIN, `Cuéntanos un poco más (mínimo ${MESSAGE_MIN} caracteres).`)
      .max(MESSAGE_MAX, `El mensaje es demasiado largo (máximo ${MESSAGE_MAX.toLocaleString('es-ES')} caracteres).`),
  );

export const openTicketFormSchema = z.object({
  departmentId: z.coerce
    .number({ invalid_type_error: 'Elige un departamento.' })
    .int('Elige un departamento.')
    .positive('Elige un departamento.'),
  subject: z
    .string({ required_error: 'Escribe el asunto.', invalid_type_error: 'Escribe el asunto.' })
    .transform(cleanSubject)
    .pipe(z.string().min(3, 'Escribe un asunto un poco más largo.').max(SUBJECT_MAX, `El asunto es demasiado largo (máximo ${SUBJECT_MAX} caracteres).`)),
  message: messageField,
  priority: z.enum(['Low', 'Medium', 'High'], { errorMap: () => ({ message: 'Elige la prioridad.' }) }).default('Medium'),
  related: z
    .string()
    .optional()
    .transform((v, ctx) => {
      if (v === undefined || v.trim() === '') return null;
      const ref = parseRelatedValue(v);
      if (!ref) ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'El servicio elegido no es válido.' });
      return ref;
    }),
});

export type OpenTicketForm = z.output<typeof openTicketFormSchema>;

export const replyFormSchema = z.object({ message: messageField });

export type FieldErrors = Partial<Record<'departmentId' | 'subject' | 'message' | 'priority' | 'related' | 'attachments', string>>;

export function fieldErrorsOf(error: z.ZodError): FieldErrors {
  const out: FieldErrors = {};
  for (const issue of error.issues) {
    const key = String(issue.path[0] ?? '') as keyof FieldErrors;
    if (key && !out[key]) out[key] = issue.message;
  }
  return out;
}

// ─── adjuntos ────────────────────────────────────────────────────────────────

/**
 * Nombre seguro: sin rutas, sin controles, solo letras (también acentuadas), cifras, punto, guion y
 * guion bajo; máximo 100 caracteres conservando la extensión. Nunca empieza por punto.
 */
export function sanitizeFilename(raw: string): string {
  const base = raw.replace(/\\/g, '/').split('/').pop() ?? '';
  const ext = extensionOf(base);
  let stem = ext ? base.slice(0, -(ext.length + 1)) : base;
  stem = stem
    .normalize('NFC')
    .replace(CONTROL_CHARS, '')
    .replace(/[^\p{L}\p{N}._-]+/gu, '-')
    .replace(/-{2,}/g, '-')
    .replace(/^[.-]+|[.-]+$/g, '');
  const maxStem = 100 - (ext ? ext.length + 1 : 0);
  stem = (stem || 'adjunto').slice(0, maxStem);
  return ext ? `${stem}.${ext}` : stem;
}

function startsWith(bytes: Uint8Array, signature: readonly number[]): boolean {
  return signature.every((b, i) => bytes[i] === b);
}

/** ¿El contenido es del tipo que dice la extensión? (firma de los primeros bytes). */
export function contentMatchesExtension(ext: string, bytes: Uint8Array): boolean {
  switch (ext) {
    case 'jpg':
    case 'jpeg':
      return startsWith(bytes, [0xff, 0xd8, 0xff]);
    case 'png':
      return startsWith(bytes, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    case 'gif':
      return startsWith(bytes, [0x47, 0x49, 0x46, 0x38]);
    case 'pdf':
      return startsWith(bytes, [0x25, 0x50, 0x44, 0x46]);
    case 'zip':
      return startsWith(bytes, [0x50, 0x4b, 0x03, 0x04]) || startsWith(bytes, [0x50, 0x4b, 0x05, 0x06]);
    case 'txt':
    case 'log': {
      // Texto: sin bytes nulos y UTF-8 válido en los primeros 64 KB.
      const head = bytes.subarray(0, 65_536);
      if (head.includes(0)) return false;
      try {
        new TextDecoder('utf-8', { fatal: true }).decode(head.length < bytes.length ? trimPartialUtf8(head) : head);
        return true;
      } catch {
        return false;
      }
    }
    default:
      return false;
  }
}

/** Quita una secuencia UTF-8 cortada al final de un trozo. */
function trimPartialUtf8(chunk: Uint8Array): Uint8Array {
  let end = chunk.length;
  for (let back = 1; back <= 3 && end - back >= 0; back += 1) {
    const b = chunk[end - back]!;
    if ((b & 0xc0) === 0x80) continue; // byte de continuación
    const needed = b >= 0xf0 ? 4 : b >= 0xe0 ? 3 : b >= 0xc0 ? 2 : 1;
    if (needed > back) end -= back;
    break;
  }
  return chunk.subarray(0, end);
}

export interface IncomingFile {
  name: string;
  bytes: Uint8Array;
}

export interface ValidAttachment {
  name: string;
  dataBase64: string;
  size: number;
}

export type AttachmentCheck = { ok: true; files: ValidAttachment[] } | { ok: false; message: string };

/** Valida número, tamaño, extensión y contenido de los adjuntos. Los ficheros vacíos (campo sin usar) se ignoran. */
export function validateAttachments(files: readonly IncomingFile[]): AttachmentCheck {
  const real = files.filter(f => f.bytes.length > 0 || f.name.trim() !== '');
  if (real.length > ATTACHMENT_LIMITS.maxFiles) return { ok: false, message: `Puedes adjuntar como máximo ${ATTACHMENT_LIMITS.maxFiles} archivos.` };
  let total = 0;
  const out: ValidAttachment[] = [];
  for (const f of real) {
    const name = sanitizeFilename(f.name);
    if (f.bytes.length === 0) return { ok: false, message: `«${name}» está vacío.` };
    if (f.bytes.length > ATTACHMENT_LIMITS.maxFileBytes) return { ok: false, message: `«${name}» pesa más de 2 MB.` };
    total += f.bytes.length;
    if (total > ATTACHMENT_LIMITS.maxTotalBytes) return { ok: false, message: 'Los adjuntos pasan de 3 MB en total.' };
    const ext = extensionOf(name);
    if (!(ATTACHMENT_LIMITS.extensions as readonly string[]).includes(ext)) return { ok: false, message: `«${name}»: ese tipo de archivo no se admite. ${ATTACHMENT_HELP}` };
    if (!contentMatchesExtension(ext, f.bytes)) return { ok: false, message: `«${name}» no parece un archivo ${ext.toUpperCase()} válido.` };
    out.push({ name, dataBase64: Buffer.from(f.bytes).toString('base64'), size: f.bytes.length });
  }
  return { ok: true, files: out };
}

/**
 * Tipo para la descarga. Siempre se descarga (`Content-Disposition: attachment`), nunca se pinta en la
 * página: lo que no es imagen, PDF o texto va como binario genérico.
 */
export function downloadContentType(filename: string): string {
  switch (extensionOf(filename)) {
    case 'jpg':
    case 'jpeg':
      return 'image/jpeg';
    case 'png':
      return 'image/png';
    case 'gif':
      return 'image/gif';
    case 'pdf':
      return 'application/pdf';
    case 'txt':
    case 'log':
      return 'text/plain; charset=utf-8';
    case 'zip':
      return 'application/zip';
    default:
      return 'application/octet-stream';
  }
}

/** `Content-Disposition` con nombre ASCII de respaldo y el nombre UTF-8 (RFC 6266 / 5987). */
export function contentDisposition(filename: string): string {
  const safe = sanitizeFilename(filename);
  const ascii = safe.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^\x20-\x7e]/g, '_').replace(/["\\]/g, '_');
  return `attachment; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(safe)}`;
}

/**
 * En `GetTicket` el primer mensaje es el del propio ticket (`replyid` 0 en WHMCS): sus adjuntos se piden
 * con `type=ticket` y el id del ticket; los de las respuestas, con `type=reply` y el id de la respuesta.
 */
export function attachmentRequest(ticketId: number, messages: readonly TicketMessage[], replyId: number, index: number):
  | { ticketId: number; replyId: number; type: 'ticket' | 'reply'; index: number; filename: string }
  | null {
  const position = messages.findIndex(m => m.replyId === replyId);
  if (position < 0) return null;
  const attachment = messages[position]!.attachments.find(a => a.index === index);
  if (!attachment) return null;
  return { ticketId, replyId, type: position === 0 ? 'ticket' : 'reply', index, filename: attachment.filename };
}

// ─── mensajes: pintado seguro ────────────────────────────────────────────────

export type MessageSegment = { type: 'text'; text: string } | { type: 'link'; href: string; text: string };
export type MessageParagraph = MessageSegment[][];

const ENTITY: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', euro: '€' };

/** Decodifica entidades HTML con nombre y numéricas (WHMCS guarda los mensajes escapados). */
export function decodeHtmlEntities(s: string): string {
  return s.replace(/&(#x[0-9a-f]{1,6}|#\d{1,7}|[a-z]{2,6});/gi, (match, code: string) => {
    if (code[0] === '#') {
      const n = code[1] === 'x' || code[1] === 'X' ? parseInt(code.slice(2), 16) : parseInt(code.slice(1), 10);
      return Number.isFinite(n) && n > 0 && n <= 0x10ffff && !(n >= 0xd800 && n <= 0xdfff) ? String.fromCodePoint(n) : match;
    }
    return ENTITY[code.toLowerCase()] ?? match;
  });
}

/**
 * Texto plano de un mensaje de WHMCS. Los mensajes antiguos pueden traer HTML real (`<br />`, `<p>`):
 * se convierten los saltos y se quitan las etiquetas; DESPUÉS se decodifican las entidades, así lo que
 * el cliente escribió como `&lt;script&gt;` se ve como texto. Nada de esto llega nunca como HTML:
 * React lo escapa al pintarlo.
 */
export function messageToPlainText(raw: string): string {
  const withBreaks = raw
    .replace(/\r\n?/g, '\n')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|li|h[1-6])\s*>/gi, '\n')
    .replace(/<(p|div|li|h[1-6])(\s[^<>]*)?>/gi, '\n')
    .replace(/<[a-z!/][^<>]*>/gi, '');
  return decodeHtmlEntities(withBreaks).replace(/\n{3,}/g, '\n\n').trim();
}

const URL_RE = /\bhttps?:\/\/[^\s<>"'`]+/gi;
const TRAILING_PUNCT = /[),.;:!?»]+$/;

/** Divide una línea en texto y enlaces (solo http/https). */
export function linkify(line: string): MessageSegment[] {
  const out: MessageSegment[] = [];
  let last = 0;
  for (const match of line.matchAll(URL_RE)) {
    let url = match[0];
    const trail = TRAILING_PUNCT.exec(url)?.[0] ?? '';
    if (trail) url = url.slice(0, -trail.length);
    const start = match.index ?? 0;
    if (start > last) out.push({ type: 'text', text: line.slice(last, start) });
    let href: string | null = null;
    try {
      const parsed = new URL(url);
      if (parsed.protocol === 'http:' || parsed.protocol === 'https:') href = parsed.href;
    } catch {
      href = null;
    }
    out.push(href ? { type: 'link', href, text: url } : { type: 'text', text: url });
    last = start + url.length;
  }
  if (last < line.length) out.push({ type: 'text', text: line.slice(last) });
  return out.length > 0 ? out : [{ type: 'text', text: '' }];
}

/** Mensaje → párrafos → líneas → segmentos. */
export function renderMessage(raw: string): MessageParagraph[] {
  const text = messageToPlainText(raw);
  if (text === '') return [];
  return text.split(/\n{2,}/).map(paragraph => paragraph.split('\n').map(linkify));
}
