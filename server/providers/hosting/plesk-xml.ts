/**
 * XML mínimo para la API XML de Plesk (`/enterprise/control/agent.php`). Sin dependencias.
 *
 * - `xml(name, ...children)` construye elementos ESCAPANDO todo el texto: ningún dato del cliente puede
 *   abrir o cerrar una etiqueta (prueba en plesk.test.ts).
 * - `parseXml` lee las respuestas de Plesk (XML simple: elementos, texto, CDATA, entidades; los atributos
 *   se ignoran porque Plesk no los usa en las respuestas).
 */

export type XmlChild = string | number | boolean | null | undefined | XmlFragment | XmlChild[];

/** Fragmento ya construido (y escapado) por `xml()`. */
export class XmlFragment {
  constructor(readonly raw: string) {}
  toString(): string {
    return this.raw;
  }
}

const NAME = /^[a-z_][a-z0-9_.-]*$/i;

export function escapeXml(value: string): string {
  // Fuera también los caracteres de control que XML 1.0 no admite.
  return value.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' })[c]!);
}

function render(child: XmlChild): string {
  if (child === null || child === undefined) return '';
  if (child instanceof XmlFragment) return child.raw;
  if (Array.isArray(child)) return child.map(render).join('');
  if (typeof child === 'boolean') return child ? 'true' : 'false';
  return escapeXml(String(child));
}

/** `<name>…</name>` (o `<name/>` si no tiene hijos). El nombre solo puede ser un nombre XML literal del código. */
export function xml(name: string, ...children: XmlChild[]): XmlFragment {
  if (!NAME.test(name)) throw new Error('nombre de elemento XML no válido');
  const inner = children.map(render).join('');
  return new XmlFragment(inner === '' ? `<${name}/>` : `<${name}>${inner}</${name}>`);
}

/** Paquete completo para agent.php. */
export function packet(...children: XmlChild[]): string {
  return `<?xml version="1.0" encoding="UTF-8"?>${xml('packet', ...children).raw}`;
}

// ─── lectura ────────────────────────────────────────────────────────────────

export interface XmlNode {
  name: string;
  children: XmlNode[];
  /** Texto directo del elemento (sin el de sus hijos), ya sin entidades. */
  text: string;
}

export class XmlParseError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'XmlParseError';
  }
}

function decodeEntities(s: string): string {
  return s.replace(/&(#x[0-9a-f]+|#\d+|amp|lt|gt|quot|apos);/gi, (_, e: string) => {
    const k = e.toLowerCase();
    if (k === 'amp') return '&';
    if (k === 'lt') return '<';
    if (k === 'gt') return '>';
    if (k === 'quot') return '"';
    if (k === 'apos') return "'";
    const code = k.startsWith('#x') ? parseInt(k.slice(2), 16) : parseInt(k.slice(1), 10);
    return Number.isFinite(code) && code > 0 && code < 0x110000 ? String.fromCodePoint(code) : '';
  });
}

/** Analiza un documento XML y devuelve su elemento raíz. Lanza `XmlParseError` si está mal formado. */
export function parseXml(input: string): XmlNode {
  let i = 0;
  const src = input;
  const len = src.length;
  const stack: XmlNode[] = [];
  let root: XmlNode | null = null;

  const skipTo = (marker: string) => {
    const end = src.indexOf(marker, i);
    if (end === -1) throw new XmlParseError('XML incompleto');
    i = end + marker.length;
  };

  while (i < len) {
    const lt = src.indexOf('<', i);
    const textEnd = lt === -1 ? len : lt;
    if (textEnd > i) {
      const text = src.slice(i, textEnd);
      const top = stack[stack.length - 1];
      if (top) top.text += decodeEntities(text);
      else if (text.trim() !== '') throw new XmlParseError('texto fuera del elemento raíz');
    }
    if (lt === -1) break;
    i = lt;
    if (src.startsWith('<?', i)) {
      skipTo('?>');
    } else if (src.startsWith('<!--', i)) {
      skipTo('-->');
    } else if (src.startsWith('<![CDATA[', i)) {
      const start = i + 9;
      skipTo(']]>');
      const top = stack[stack.length - 1];
      if (!top) throw new XmlParseError('CDATA fuera del elemento raíz');
      top.text += src.slice(start, i - 3);
    } else if (src.startsWith('<!', i)) {
      skipTo('>');
    } else if (src.startsWith('</', i)) {
      const end = src.indexOf('>', i);
      if (end === -1) throw new XmlParseError('XML incompleto');
      const name = src.slice(i + 2, end).trim();
      const top = stack.pop();
      if (!top || top.name !== name) throw new XmlParseError('etiquetas cruzadas');
      i = end + 1;
    } else {
      const end = src.indexOf('>', i);
      if (end === -1) throw new XmlParseError('XML incompleto');
      let body = src.slice(i + 1, end);
      const selfClosing = body.endsWith('/');
      if (selfClosing) body = body.slice(0, -1);
      const name = body.trim().split(/\s+/)[0] ?? '';
      if (!NAME.test(name)) throw new XmlParseError('nombre de elemento no válido');
      const node: XmlNode = { name, children: [], text: '' };
      const parent = stack[stack.length - 1];
      if (parent) parent.children.push(node);
      else if (root) throw new XmlParseError('más de un elemento raíz');
      else root = node;
      if (!selfClosing) stack.push(node);
      i = end + 1;
    }
  }
  if (stack.length > 0 || !root) throw new XmlParseError('XML incompleto');
  return root;
}

// ─── navegación ─────────────────────────────────────────────────────────────

export function child(node: XmlNode | null | undefined, name: string): XmlNode | null {
  return node?.children.find(c => c.name === name) ?? null;
}

export function childrenNamed(node: XmlNode | null | undefined, name: string): XmlNode[] {
  return node ? node.children.filter(c => c.name === name) : [];
}

/** Sigue una ruta `a/b/c` y devuelve el nodo (el primero en cada nivel). */
export function at(node: XmlNode | null | undefined, path: string): XmlNode | null {
  let cur: XmlNode | null | undefined = node;
  for (const part of path.split('/')) {
    if (!cur) return null;
    cur = child(cur, part);
  }
  return cur ?? null;
}

/** Texto (recortado) en la ruta, o null si no existe. */
export function textAt(node: XmlNode | null | undefined, path: string): string | null {
  const n = at(node, path);
  return n ? n.text.trim() : null;
}

/** Todos los nodos que encajan con la ruta (en cada nivel, todos los hijos con ese nombre). */
export function allAt(node: XmlNode | null | undefined, path: string): XmlNode[] {
  let level: XmlNode[] = node ? [node] : [];
  for (const part of path.split('/')) level = level.flatMap(n => childrenNamed(n, part));
  return level;
}

/** Propiedades `<property><name>…</name><value>…</value></property>` como mapa. */
export function properties(node: XmlNode | null | undefined, tag = 'property'): Map<string, string> {
  const out = new Map<string, string>();
  for (const p of childrenNamed(node, tag)) {
    const name = textAt(p, 'name');
    if (name) out.set(name, textAt(p, 'value') ?? '');
  }
  return out;
}

export function boolText(value: string | null | undefined): boolean {
  return value === 'true' || value === '1' || value === 'on';
}

export function numText(value: string | null | undefined): number | null {
  if (value === null || value === undefined || value.trim() === '') return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}
