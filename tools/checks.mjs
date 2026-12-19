// Fase 3 · Comprueba la web servida (next start, ver tools/serve.sh) por HTTP: enlaces internos rotos, recursos
// cargados desde cloudin.pro y dominios externos de los que se cargan recursos (HTML + CSS + JS).
// Antes leía out/ (output: 'export'); desde el 2026-12-19 la web corre con servidor y se rastrea por HTTP.
// Recorre todas las URL de los sitemaps más la home y la 404. Escribe _inventory/checks.json.
// Uso: node tools/checks.mjs   (BASE_URL=http://localhost:3100 para otro puerto)
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '..');
const BASE = (process.env.BASE_URL ?? 'http://localhost:3000').replace(/\/$/, '');
const SITE = 'https://cloudin.pro';

async function get(url) {
  const r = await fetch(url, { redirect: 'manual' });
  return { status: r.status, location: r.headers.get('location'), type: r.headers.get('content-type') ?? '', text: r.status < 300 ? await r.text() : '' };
}

// 1) Páginas: las de los sitemaps (con la URL pública cambiada por la local)
const pages = new Set(['/', '/no-existe-xyz/']);
for (const sm of ['/sitemap_index.xml', '/sitemap.xml', '/page-sitemap.xml', '/post-sitemap.xml', '/academy-sitemap.xml']) {
  const r = await get(BASE + sm);
  if (r.status !== 200) { console.log('sitemap no disponible', sm, r.status); continue; }
  for (const m of r.text.matchAll(/<loc>([^<]+)<\/loc>/g)) {
    const u = m[1].trim();
    if (u.startsWith(SITE) && !u.endsWith('.xml')) pages.add(u.slice(SITE.length) || '/');
  }
}

// 2) Cada página: enlaces internos y recursos
const linkStatus = new Map();
async function checkLink(href) {
  const clean = decodeURIComponent(href.split('#')[0].split('?')[0]) || '/';
  if (linkStatus.has(clean)) return linkStatus.get(clean);
  let url = BASE + encodeURI(clean), status = 0;
  for (let hop = 0; hop < 5; hop++) {
    const r = await fetch(url, { method: 'GET', redirect: 'manual' });
    status = r.status;
    if (status >= 300 && status < 400 && r.headers.get('location')) { url = new URL(r.headers.get('location'), url).href; continue; }
    break;
  }
  linkStatus.set(clean, status);
  return status;
}

const broken = [], fromOrigin = new Set(), external = new Set(), cssSeen = new Set(), pageErrors = [];
function classify(u, from) {
  if (!u || u.startsWith('data:') || (u.startsWith('/') && !u.startsWith('//'))) return;
  try {
    const x = new URL(u.startsWith('//') ? 'https:' + u : u);
    if (/(^|\.)cloudin\.pro$/.test(x.hostname)) fromOrigin.add(`${u} (en ${from})`);
    else if (/^https?:$/.test(x.protocol)) external.add(x.hostname);
  } catch { /* relativo */ }
}

for (const p of pages) {
  const r = await get(BASE + p);
  if (p !== '/no-existe-xyz/' && r.status !== 200) { pageErrors.push({ page: p, status: r.status }); continue; }
  const html = r.text;
  for (const m of html.matchAll(/<a\b[^>]*\shref="([^"]+)"/g)) {
    const h = m[1].replace(/&amp;/g, '&');
    if (h.startsWith('/') && !h.startsWith('//')) {
      const st = await checkLink(h);
      if (st >= 400) broken.push({ from: p, href: h, status: st });
    }
  }
  for (const m of html.matchAll(/\s(?:src|poster)="([^"]+)"/g)) classify(m[1], p);
  for (const m of html.matchAll(/\ssrcset="([^"]+)"/g)) m[1].split(',').forEach(s => classify(s.trim().split(/\s+/)[0], p));
  for (const m of html.matchAll(/<link\b([^>]*)>/g)) {
    const rl = /rel="([^"]+)"/.exec(m[1])?.[1] ?? '';
    const h = /href="([^"]+)"/.exec(m[1])?.[1];
    if (h && /stylesheet|preload|icon|apple-touch-icon|manifest|modulepreload/.test(rl)) {
      classify(h, p);
      if (/stylesheet/.test(rl) && h.startsWith('/') && !cssSeen.has(h)) {
        cssSeen.add(h);
        const css = await get(BASE + h);
        for (const u of css.text.matchAll(/url\(["']?([^"')]+)["']?\)/g)) classify(u[1], h);
      }
    }
  }
  for (const m of html.matchAll(/url\(["']?([^"')]+)["']?\)/g)) classify(m[1], p);
}

const res = { pages: pages.size, pageErrors, broken, fromOrigin: [...fromOrigin], external: [...external].sort() };
fs.mkdirSync(path.join(ROOT, '_inventory'), { recursive: true });
fs.writeFileSync(path.join(ROOT, '_inventory/checks.json'), JSON.stringify(res, null, 1));
console.log('páginas', pages.size, '| páginas con error', pageErrors.length, '| enlaces rotos', broken.length, '| desde cloudin.pro', res.fromOrigin.length, '| externos', res.external.join(', '));
if (pageErrors.length) console.log(pageErrors.slice(0, 20));
if (broken.length) console.log(broken.slice(0, 20));
process.exit(pageErrors.length || broken.length ? 1 : 0);
