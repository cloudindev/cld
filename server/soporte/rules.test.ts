import { describe, expect, it } from 'vitest';
import {
  applyFilter,
  attachmentRequest,
  contentDisposition,
  contentMatchesExtension,
  countByFilter,
  departmentIdForKey,
  departmentKeyOf,
  downloadContentType,
  filterOfStatus,
  linkify,
  messageToPlainText,
  openTicketFormSchema,
  parseFilter,
  parseRelatedValue,
  readPrefill,
  renderMessage,
  replyFormSchema,
  sanitizeFilename,
  sortTickets,
  validateAttachments,
  visibleDepartments,
} from './rules';

const PNG = Uint8Array.from(Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64'));
const text = (s: string) => new TextEncoder().encode(s);

describe('soporte · filtros y orden', () => {
  it('agrupa los estados de WHMCS', () => {
    expect(filterOfStatus('Answered')).toBe('respondidos');
    expect(filterOfStatus('Closed')).toBe('cerrados');
    for (const s of ['Open', 'Customer-Reply', 'In Progress', 'On Hold', 'Estado propio']) expect(filterOfStatus(s)).toBe('abiertos');
  });

  it('filtro de la URL: solo los conocidos', () => {
    expect(parseFilter('cerrados')).toBe('cerrados');
    expect(parseFilter(['respondidos'])).toBe('respondidos');
    for (const bad of [undefined, '', 'CERRADOS', '<script>', 42]) expect(parseFilter(bad)).toBe('todos');
  });

  it('cuenta, filtra y ordena (respondidos primero, luego por actividad)', () => {
    const t = [
      { ticketId: 1, status: 'Closed', lastReply: '2026-12-18 10:00:00', date: null },
      { ticketId: 2, status: 'Open', lastReply: '2026-12-17 10:00:00', date: null },
      { ticketId: 3, status: 'Answered', lastReply: '2026-12-01 10:00:00', date: null },
      { ticketId: 4, status: 'Customer-Reply', lastReply: '2026-12-18 09:00:00', date: null },
    ];
    expect(countByFilter(t)).toEqual({ todos: 4, abiertos: 2, respondidos: 1, cerrados: 1 });
    expect(applyFilter(t, 'abiertos').map(x => x.ticketId)).toEqual([2, 4]);
    expect(sortTickets(t).map(x => x.ticketId)).toEqual([3, 4, 2, 1]);
  });
});

describe('soporte · departamentos', () => {
  const depts = [
    { departmentId: 1, name: 'Soporte técnico' },
    { departmentId: 2, name: 'Facturación' },
    { departmentId: 3, name: 'Comercial' },
    { departmentId: 9, name: 'Interno (sistemas)' },
  ];
  it('clave por nombre, con o sin acentos', () => {
    expect(departmentKeyOf('Soporte Tecnico')).toBe('tecnico');
    expect(departmentKeyOf('Administración y facturación')).toBe('facturacion');
    expect(departmentKeyOf('Ventas')).toBe('comercial');
    expect(departmentKeyOf('Interno (sistemas)')).toBeNull();
    expect(departmentIdForKey(depts, 'facturacion')).toBe(2);
    expect(departmentIdForKey(depts, 'otro')).toBeNull();
  });
  it('SUPPORT_DEPARTMENT_IDS limita los que se ofrecen', () => {
    expect(visibleDepartments(depts, undefined)).toHaveLength(4);
    expect(visibleDepartments(depts, '1, 2,3').map(d => d.departmentId)).toEqual([1, 2, 3]);
    expect(visibleDepartments(depts, 'basura')).toHaveLength(4);
  });
});

describe('soporte · precarga y formularios', () => {
  it('lee los parámetros en español y en inglés y limpia el asunto', () => {
    expect(readPrefill({ servicio: '5101', asunto: 'Acceso\r\nSSH\u0000', departamento: 'tecnico' })).toEqual({ serviceId: '5101', domainId: undefined, subject: 'Acceso SSH', department: 'tecnico' });
    expect(readPrefill({ service: '5', domain: '8', subject: 'x'.repeat(400), department: 'hack' })).toMatchObject({ serviceId: '5', domainId: '8', department: undefined });
    expect(readPrefill({ subject: 'x'.repeat(400) }).subject).toHaveLength(150);
  });

  it('servicio o dominio relacionado: formato estricto', () => {
    expect(parseRelatedValue('service:5101')).toEqual({ kind: 'service', id: 5101 });
    expect(parseRelatedValue('domain:8101')).toEqual({ kind: 'domain', id: 8101 });
    for (const bad of ['service:0', 'service:-1', 'invoice:1', 'service:1;drop', 'domain:99999999999', '', null]) expect(parseRelatedValue(bad)).toBeNull();
  });

  it('valida el ticket nuevo', () => {
    const ok = openTicketFormSchema.safeParse({ departmentId: '1', subject: '  No va  el correo ', message: 'Desde ayer no me llegan correos.', priority: 'High', related: 'service:5101' });
    expect(ok.success && ok.data).toMatchObject({ departmentId: 1, subject: 'No va el correo', priority: 'High', related: { kind: 'service', id: 5101 } });
    const noRelated = openTicketFormSchema.safeParse({ departmentId: '2', subject: 'Factura', message: 'La factura tiene la dirección antigua.', related: '' });
    expect(noRelated.success && noRelated.data.related).toBeNull();
    expect(noRelated.success && noRelated.data.priority).toBe('Medium');
    const bad = openTicketFormSchema.safeParse({ departmentId: 'x', subject: 'a', message: 'corto', priority: 'Urgente', related: 'service:abc' });
    expect(bad.success).toBe(false);
    if (!bad.success) expect(new Set(bad.error.issues.map(i => i.path[0]))).toEqual(new Set(['departmentId', 'subject', 'message', 'priority', 'related']));
  });

  it('valida la respuesta (sin controles, con saltos)', () => {
    const r = replyFormSchema.safeParse({ message: 'Hola\r\nya funciona\u0007, gracias.' });
    expect(r.success && r.data.message).toBe('Hola\nya funciona, gracias.');
    expect(replyFormSchema.safeParse({ message: '   ' }).success).toBe(false);
    expect(replyFormSchema.safeParse({ message: 'x'.repeat(20_001) }).success).toBe(false);
  });
});

describe('soporte · adjuntos', () => {
  it('nombres seguros', () => {
    expect(sanitizeFilename('../../etc/passwd')).toBe('passwd');
    expect(sanitizeFilename('C:\\Users\\yo\\captura pantalla (1).PNG')).toBe('captura-pantalla-1.png');
    expect(sanitizeFilename('.htaccess')).toBe('adjunto.htaccess');
    expect(sanitizeFilename('factura «diciembre».pdf')).toBe('factura-diciembre.pdf');
    expect(sanitizeFilename(`${'a'.repeat(300)}.pdf`)).toHaveLength(100);
    expect(sanitizeFilename('año.txt')).toBe('año.txt');
  });

  it('el contenido tiene que coincidir con la extensión', () => {
    expect(contentMatchesExtension('png', PNG)).toBe(true);
    expect(contentMatchesExtension('jpg', PNG)).toBe(false);
    expect(contentMatchesExtension('pdf', text('%PDF-1.7'))).toBe(true);
    expect(contentMatchesExtension('txt', text('Hola, ñandú'))).toBe(true);
    expect(contentMatchesExtension('txt', Uint8Array.from([0x48, 0x00, 0x49]))).toBe(false);
    expect(contentMatchesExtension('txt', Uint8Array.from([0xff, 0xfe, 0xfd]))).toBe(false);
    expect(contentMatchesExtension('exe', text('MZ'))).toBe(false);
  });

  it('límites de número, tamaño y tipo', () => {
    expect(validateAttachments([])).toEqual({ ok: true, files: [] });
    const ok = validateAttachments([{ name: 'captura.png', bytes: PNG }, { name: 'log.txt', bytes: text('error 500') }]);
    expect(ok.ok && ok.files.map(f => f.name)).toEqual(['captura.png', 'log.txt']);
    expect(ok.ok && Buffer.from(ok.files[0]!.dataBase64, 'base64').equals(Buffer.from(PNG))).toBe(true);

    const big = new Uint8Array(2 * 1024 * 1024 + 1);
    big.set([0x25, 0x50, 0x44, 0x46]);
    expect(validateAttachments([{ name: 'a.pdf', bytes: big }])).toMatchObject({ ok: false, message: expect.stringContaining('2 MB') });

    const almost = new Uint8Array(1.6 * 1024 * 1024);
    almost.set([0x25, 0x50, 0x44, 0x46]);
    expect(validateAttachments([{ name: 'a.pdf', bytes: almost }, { name: 'b.pdf', bytes: almost }])).toMatchObject({ ok: false, message: expect.stringContaining('3 MB') });

    const four = Array.from({ length: 4 }, (_, i) => ({ name: `${i}.txt`, bytes: text('x') }));
    expect(validateAttachments(four)).toMatchObject({ ok: false, message: expect.stringContaining('3 archivos') });
    expect(validateAttachments([{ name: 'pagina.html', bytes: text('<script>alert(1)</script>') }])).toMatchObject({ ok: false });
    expect(validateAttachments([{ name: 'virus.png', bytes: text('MZ…') }])).toMatchObject({ ok: false, message: expect.stringContaining('no parece') });
    expect(validateAttachments([{ name: 'vacio.txt', bytes: new Uint8Array() }])).toMatchObject({ ok: false });
    // El campo de fichero vacío del formulario (sin nombre ni bytes) no cuenta.
    expect(validateAttachments([{ name: '', bytes: new Uint8Array() }])).toEqual({ ok: true, files: [] });
  });

  it('descarga: siempre como adjunto y con tipo seguro', () => {
    expect(contentDisposition('captura «1».png')).toBe(`attachment; filename="captura-1.png"; filename*=UTF-8''captura-1.png`);
    expect(contentDisposition('año "x".txt')).toMatch(/^attachment; filename="ano-x\.txt"; filename\*=UTF-8''a%C3%B1o-x\.txt$/);
    expect(downloadContentType('x.png')).toBe('image/png');
    expect(downloadContentType('x.html')).toBe('application/octet-stream');
    expect(downloadContentType('x.svg')).toBe('application/octet-stream');
  });

  it('el primer mensaje es el del ticket (type=ticket); el resto, respuestas', () => {
    const messages = [
      { replyId: 0, date: null, author: 'client' as const, authorName: '', message: '', attachments: [{ index: 0, filename: 'a.png' }] },
      { replyId: 55, date: null, author: 'staff' as const, authorName: '', message: '', attachments: [{ index: 1, filename: 'b.pdf' }] },
    ];
    expect(attachmentRequest(10, messages, 0, 0)).toEqual({ ticketId: 10, replyId: 0, type: 'ticket', index: 0, filename: 'a.png' });
    expect(attachmentRequest(10, messages, 55, 1)).toEqual({ ticketId: 10, replyId: 55, type: 'reply', index: 1, filename: 'b.pdf' });
    // Una respuesta o un índice que no son de este ticket: nada.
    expect(attachmentRequest(10, messages, 56, 0)).toBeNull();
    expect(attachmentRequest(10, messages, 55, 0)).toBeNull();
  });
});

describe('soporte · pintado seguro de mensajes', () => {
  it('quita el HTML real y luego decodifica entidades (el texto escapado se ve como texto)', () => {
    expect(messageToPlainText('Hola<br />\nmundo<p>y</p>adiós')).toBe('Hola\n\nmundo\ny\nadiós');
    expect(messageToPlainText('Sale <img src=x onerror="alert(1)"> y &lt;script&gt;alert(2)&lt;/script&gt;')).toBe('Sale  y <script>alert(2)</script>');
    expect(messageToPlainText('5 &gt; 3 &amp;&amp; 10&euro; &#128512; &#x41;')).toBe('5 > 3 && 10€ 😀 A');
    expect(messageToPlainText('&#0; &#xD800; &bogus;')).toBe('&#0; &#xD800; &bogus;');
  });

  it('solo enlaza http y https, sin la puntuación final', () => {
    expect(linkify('Mira https://cloudin.pro/hosting/, gracias.')).toEqual([
      { type: 'text', text: 'Mira ' },
      { type: 'link', href: 'https://cloudin.pro/hosting/', text: 'https://cloudin.pro/hosting/' },
      { type: 'text', text: ', gracias.' },
    ]);
    const evil = linkify('javascript:alert(1) data:text/html,<b>x</b> vbscript:x');
    expect(evil.every(s => s.type === 'text')).toBe(true);
  });

  it('párrafos y líneas; ningún segmento es HTML', () => {
    const r = renderMessage('Hola,\n\nlínea 1\nlínea 2 <script>x</script>');
    expect(r).toHaveLength(2);
    expect(r[1]).toHaveLength(2);
    expect(r[1]![1]!.map(s => s.type)).toEqual(['text']);
    expect(renderMessage('   ')).toEqual([]);
  });
});
