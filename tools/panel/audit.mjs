// Auditoría del panel (NOTAS.md, punto 55): npx tsx tools/panel/audit.mjs. Scroll horizontal, campos sin etiqueta, enlaces vacíos, textos rotos y foco.
import { chromium } from '@playwright/test';
const BASE = process.env.BASE_URL ?? 'http://localhost:3210';
const SKIP = /\/(pdf|whmcs|adjuntos|enviar|responder|cerrar|salir)\/|\/panel\/confirmar\/|\/soporte\/nuevo\/\?/;
const { allNavHrefs } = await import('../../components/panel/shell/nav-model.ts');
const BAD = [/\bundefined\b/, /\bnull\b/, /\bNaN\b/, /\[object/, /\bLoading\b/, /\bSubmit\b/, /\bCancel\b/, /\bSave\b/, /\bDelete\b/, /\bError:/, /\bInvalid\b/, /lorem/i, /\s{2,}[.,]/];
const browser = await chromium.launch();
const out = [];
for (const vp of [{ width: 1440, height: 900 }, { width: 390, height: 844 }]) {
  const ctx = await browser.newContext({ viewport: vp, locale: 'es-ES' });
  const page = await ctx.newPage();
  await page.goto(`${BASE}/iniciar-sesion/?next=%2Fpanel%2F`);
  await page.getByLabel('Correo electrónico').fill('demo@cloudin.test');
  await page.locator('input[name="password"]').fill('Cloudin-Demo-2026');
  await page.getByRole('button', { name: 'Iniciar sesión' }).click();
  await page.waitForURL(u => u.pathname.startsWith('/panel/'));
  const queue = [...allNavHrefs(), '/panel/soporte/nuevo/'];
  const seen = new Set();
  while (queue.length) {
    const href = queue.shift();
    if (seen.has(href)) continue; seen.add(href);
    await page.goto(BASE + href);
    const r = await page.evaluate(() => {
      const main = document.querySelector('main') ?? document.body;
      const text = main.innerText;
      const emptyCtl = [...main.querySelectorAll('a,button')].filter(e => !(e.textContent ?? '').trim() && !e.getAttribute('aria-label') && !e.querySelector('[aria-label],img[alt]')).map(e => e.outerHTML.slice(0, 80));
      const deadLinks = [...main.querySelectorAll('a')].filter(a => { const h = a.getAttribute('href'); return h === null || h === '' || h === '#'; }).map(a => a.outerHTML.slice(0, 80));
      const noLabel = [...main.querySelectorAll('input:not([type=hidden]),select,textarea')].filter(i => { const id = i.id; return !i.closest('label') && !(id && document.querySelector(`label[for="${CSS.escape(id)}"]`)) && !i.getAttribute('aria-label') && !i.getAttribute('aria-labelledby'); }).map(i => i.outerHTML.slice(0, 80));
      const ov = document.documentElement.scrollWidth - document.documentElement.clientWidth;
      const links = [...main.querySelectorAll('a[href^="/panel/"]')].map(a => a.getAttribute('href'));
      return { text, emptyCtl, deadLinks, noLabel, ov, links };
    });
    const hits = BAD.filter(re => re.test(r.text)).map(re => { const m = re.exec(r.text); return `${re} «${r.text.slice(Math.max(0, m.index - 40), m.index + 40).replace(/\n/g, ' ')}»`; });
    const issues = [...hits, ...r.emptyCtl.map(x => 'EMPTY ' + x), ...r.deadLinks.map(x => 'DEAD ' + x), ...r.noLabel.map(x => 'NOLABEL ' + x), ...(r.ov > 0 ? [`OVERFLOW ${r.ov}`] : [])];
    if (issues.length) out.push(`${vp.width} ${href}\n  ${issues.join('\n  ')}`);
    for (const l of r.links) { const c = l.split('#')[0]; if (c && !SKIP.test(c) && !seen.has(c)) queue.push(c); }
  }
  // Foco visible: tabula 6 veces en /panel/ y mide el contorno.
  await page.goto(`${BASE}/panel/facturas/`);
  for (let i = 0; i < 8; i++) {
    await page.keyboard.press('Tab');
    const f = await page.evaluate(() => { const e = document.activeElement; if (!e || e === document.body) return null; const cs = getComputedStyle(e); return `${e.tagName} ${(e.textContent ?? '').trim().slice(0, 20)} outline=${cs.outlineStyle}/${cs.outlineWidth} shadow=${cs.boxShadow.slice(0, 30)}`; });
    out.push(`FOCUS ${vp.width} ${f}`);
  }
  out.push(`visited ${vp.width}: ${seen.size}`);
  await ctx.close();
}
await browser.close();
console.log(out.join('\n'));
