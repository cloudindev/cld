/* eslint-disable @next/next/no-img-element -- piezas de gominola decorativas, ya en webp y de tamaño fijo */
// Plantillas de /hosting/ (vista general con una sección por tipo) y de cada página de tipo (/hosting-web/, …).
// Todo va dentro del marco de Frame.tsx: cada fila declara sus divisiones verticales y `rows()` pone los puntos.
import Link from 'next/link';
import type { ReactNode } from 'react';
import {
  hostingOverview as ov, hostingWeb, hostingVps, hostingGpu, hostingNode, hostingWordpress, hostingWoo,
  type HostingProduct, type Link as L, type OverviewSection, type Tone,
} from '@/content/hosting';
import { getPlans, PLAN_IDS, type PlansResult } from '@/lib/whmcs';
import { Heading, Rails, Row, cols, rows } from './Frame';
import { Arrow, Icon } from './Icons';
import { Mock } from './Mock';
import { PlanRows } from './PlanRows';
import { firstPlans, priceFrom, withoutMail } from './price';
import { Subnav, type SubnavItem } from './Subnav';
import s from './Hosting.module.css';

const tone = (t: Tone) => s[`t_${t}`] ?? '';
const isExternal = (href: string) => /^https?:\/\//.test(href);

function A({ link, className, children }: { link: L; className?: string; children?: ReactNode }) {
  const body = children ?? link.label;
  if (link.href.startsWith('#') || isExternal(link.href)) return <a href={link.href} className={className}>{body}</a>;
  return <Link href={link.href} className={className}>{body}</Link>;
}
const Btn = ({ link }: { link: L }) => <A link={link} className={s.btn}>{link.label} <Arrow /></A>;
const More = ({ link, className = s.link }: { link: L; className?: string }) => <A link={link} className={className}><span>{link.label}</span> <Arrow /></A>;

const Eyebrow = ({ children }: { children: ReactNode }) => <p className={s.eyebrow}><i aria-hidden="true" />{children}</p>;

function Cta({ marks, cta, jelly = 'cloud' }: { marks: number[]; cta: { title: string; subtitle: string; button: L; secondary?: L }; jelly?: 'web' | 'cloud' | 'chip' }) {
  return (
    <Row marks={marks} className={s.cta} as="section" label={cta.title}>
      <Heading title={cta.title} subtitle={cta.subtitle} />
      <div className={s.ctaActions}>
        <Btn link={cta.button} />
        {cta.secondary && <More link={cta.secondary} />}
      </div>
      <img className={s.ctaJelly} src={`/jelly/${jelly}.webp`} alt="" aria-hidden="true" loading="lazy" />
    </Row>
  );
}

const TYPES: SubnavItem[] = ov.sections.map(x => ({ label: x.nav.label, href: `#${x.id}`, jelly: x.nav.jelly, tone: x.tone }));

// ------------------------------------------------------------------ /hosting/
export async function HostingOverview() {
  const [web, vps] = await Promise.all([getPlans(PLAN_IDS.web), getPlans(PLAN_IDS.vps)]);
  const plans: Record<'web' | 'vps', PlansResult> = { web: firstPlans(web), vps: firstPlans(vps) };
  const h = ov.hero;

  const list: Parameters<typeof rows>[0] = [
    {
      key: 'hero', dividers: [50],
      render: m => (
        <Row marks={m} className={`${s.grid} ${s.g2} ${s.split} ${s.heroRow}`}>
          <div className={s.copy}>
            <Eyebrow>{h.eyebrow}</Eyebrow>
            <Heading level={1} title={h.title} subtitle={h.subtitle} />
            <p className={s.lead}>{h.text}</p>
            <div className={s.actions}>
              <Btn link={{ label: 'Ver tipos de hosting', href: '#hosting-web' }} />
              <More link={{ label: '¿Cuál elijo?', href: '#cual-elijo' }} />
            </div>
          </div>
          <div className={`${s.panel} ${s.t_web}`} style={{ background: 'linear-gradient(135deg, #dff0f1, #f1ebe4 55%, #e9e4fb)' }}>
            <Mock mock={h.mock} />
          </div>
        </Row>
      ),
    },
  ];

  ov.sections.forEach((x: OverviewSection, i) => {
    const from = x.priceFrom ? priceFrom(plans[x.priceFrom]) : null;
    const reverse = i % 2 === 1;
    list.push(
      {
        key: `${x.id}-label`, dividers: [],
        render: m => (
          <Row marks={m} className={`${s.label} ${tone(x.tone)}`}>
            <span className={s.labelNum}>{String(i + 1).padStart(2, '0')}</span>
            <span className={s.labelText}>{x.nav.label}</span>
            <span className={s.labelLine} aria-hidden="true" />
            <span className={s.labelAside}>{from ? `Desde ${from.amount} / mes${from.annual ? ' · contratación anual' : ''}` : x.priceNote}</span>
          </Row>
        ),
      },
      {
        key: x.id, dividers: [50],
        render: m => (
          <Row marks={m} id={x.id} as="section" label={x.nav.label} className={`${s.grid} ${s.g2} ${s.split} ${s.section} ${s.labelled} ${reverse ? s.reverse : ''} ${tone(x.tone)}`}>
            <div className={s.copy}>
              <Eyebrow>{x.eyebrow}</Eyebrow>
              <Heading title={x.title} subtitle={x.subtitle} />
              <p className={s.lead}>{x.text}</p>
              {from ? (
                <p className={s.from}>Desde <b>{from.amount}</b> / mes <span>· sin IVA</span>{from.annual && <small>Contratación anual</small>}</p>
              ) : x.priceNote ? (
                <p className={s.from}><em>{x.priceNote}</em></p>
              ) : null}
              <div className={s.actions}>
                <Btn link={x.cta} />
                <More link={x.link} />
              </div>
            </div>
            <div className={s.panel}><Mock mock={x.mock} /></div>
          </Row>
        ),
      },
      {
        key: `${x.id}-features`, dividers: cols(4),
        render: m => (
          <Row marks={m} className={`${s.grid} ${s.g4} ${tone(x.tone)}`}>
            {x.features.map((f, j) => (
              <div key={f.title} className={s.cell}>
                <span className={s.cellNum} aria-hidden="true">{`${i + 1}.${j + 1}`}</span>
                <span className={s.icon}><Icon name={f.icon} /></span>
                <h3 className={s.h3}>{f.title}</h3>
                <p className={s.text}>{f.text}</p>
              </div>
            ))}
            {x.more ? (
              <div className={`${s.cell} ${s.more}`}>
                <h3 className={s.h3}>{x.more.title}</h3>
                {x.more.links.map(l => <A key={l.href} link={l} className={s.chipLink}>{l.label} <Arrow /></A>)}
              </div>
            ) : (
              <div className={`${s.cell} ${s.more}`}>
                <h3 className={s.h3}>¿Cómo empezamos?</h3>
                <p className={s.text}>Nos cuentas tu proyecto, elegimos la máquina contigo y la ponemos en marcha.</p>
                <More link={{ label: 'Ver los pasos', href: '/hosting-gpu/#pasos' }} className={s.cellLink} />
              </div>
            )}
          </Row>
        ),
      },
    );
  });

  list.push(
    {
      key: 'guide-head', dividers: [],
      render: m => <Row marks={m} id="cual-elijo" className={`${s.head} ${s.section}`}><Heading title={ov.guide.title} subtitle={ov.guide.subtitle} /></Row>,
    },
    {
      key: 'guide', dividers: cols(3),
      render: m => (
        <Row marks={m} className={`${s.grid} ${s.g3}`}>
          {ov.guide.items.map((g, i) => (
            <div key={g.tag} className={`${s.cell} ${tone(ov.sections[i]!.tone)}`}>
              <span className={s.tag}>{g.tag}</span>
              <h3 className={s.h3}>{g.title}</h3>
              <p className={s.text}>{g.text}</p>
              <More link={g.link} className={s.cellLink} />
            </div>
          ))}
        </Row>
      ),
    },
    { key: 'cta', dividers: [], render: m => <Cta marks={m} cta={ov.cta} /> },
  );

  return (
    <div className={s.page}>
      <Subnav items={TYPES} spy />
      <Rails>{rows(list)}</Rails>
    </div>
  );
}

// ------------------------------------------------------------------ páginas de cada tipo
const FAMILY: Record<string, string> = {
  [hostingWeb.path]: hostingWeb.path, [hostingWordpress.path]: hostingWeb.path, [hostingWoo.path]: hostingWeb.path,
  [hostingVps.path]: hostingVps.path, [hostingNode.path]: hostingVps.path, [hostingGpu.path]: hostingGpu.path,
};
const PAGE_TYPES: SubnavItem[] = [
  { label: 'Hosting Web', href: hostingWeb.path, jelly: 'web', tone: 'web' },
  { label: 'Hosting VPS', href: hostingVps.path, jelly: 'cloud', tone: 'vps' },
  { label: 'Hosting IA', href: hostingGpu.path, jelly: 'chip', tone: 'ia' },
];
const USE_CASES = [hostingWordpress, hostingWoo, hostingNode].map(p => ({ label: p.card.title.replace('Hosting ', ''), href: p.path }));

// «Otros tipos de hosting»: los otros dos tipos principales y un caso de uso
function related(p: HostingProduct) {
  const order = [hostingWeb, hostingVps, hostingGpu, hostingWordpress, hostingWoo, hostingNode];
  return order.filter(x => x.path !== p.path && FAMILY[x.path] !== FAMILY[p.path]).slice(0, 2)
    .concat(order.filter(x => x.path !== p.path && FAMILY[x.path] === FAMILY[p.path]).slice(0, 1))
    .concat(order.filter(x => x.path !== p.path)).filter((x, i, a) => a.indexOf(x) === i).slice(0, 3);
}

export async function HostingProductPage({ page: p }: { page: HostingProduct }) {
  const all = p.plans ? await getPlans(PLAN_IDS[p.plans.kind]) : null;
  const plans = all && p.plans ? firstPlans(p.plans.noMail ? withoutMail(all) : all) : null;
  const h = p.hero;
  const from = plans ? priceFrom(plans) : null;

  const list: Parameters<typeof rows>[0] = [
    {
      key: 'hero', dividers: [50],
      render: m => (
        <Row marks={m} className={`${s.grid} ${s.g2} ${s.split} ${s.heroRow}`}>
          <div className={s.copy}>
            <Eyebrow>{h.eyebrow}</Eyebrow>
            <Heading level={1} title={h.title} subtitle={h.subtitle} />
            <p className={s.lead}>{h.text}</p>
            {from && <p className={s.from}>Desde <b>{from.amount}</b> / mes <span>· sin IVA</span>{from.annual && <small>Contratación anual</small>}</p>}
            <div className={s.actions}>
              <Btn link={h.cta} />
              {h.secondary && <More link={h.secondary} />}
            </div>
          </div>
          <div className={s.panel}><Mock mock={h.mock} /></div>
        </Row>
      ),
    },
  ];

  if (p.plans && plans) {
    const pl = p.plans;
    // La cabecera y las celdas de planes van juntas (comparten el ciclo de pago): dos filas de un mismo componente
    const n = plans.ok && plans.plans.length === 3 ? 3 : 4;   // 3 planes sin el de correo (WordPress, WooCommerce)
    // la cabecera de los planes (sin divisiones) recibe los puntos de la fila anterior; la de los planes, solo los suyos
    list.push({ key: 'plans', dividers: cols(n), render: () => <PlanRows plans={plans} cols={n} title={pl.title} subtitle={pl.subtitle} marks={[[50], cols(n)]} /> });
  } else if (p.steps) {
    const st = p.steps;
    list.push(
      { key: 'steps-head', dividers: [], render: m => <Row marks={m} className={s.head}><Heading title={st.title} subtitle={st.subtitle} /></Row> },
      {
        key: 'steps', dividers: cols(3),
        render: m => (
          <Row marks={m} id="pasos" as="section" label={st.title.replace(/,$/, '')} className={`${s.grid} ${s.g3} ${s.section}`}>
            {st.items.map((it, i) => (
              <div key={it.title} className={s.step}>
                <span className={s.stepNum}>{i + 1}</span>
                <h3 className={s.h3}>{it.title}</h3>
                <p className={s.text}>{it.text}</p>
              </div>
            ))}
          </Row>
        ),
      },
    );
  }

  const f = p.features;
  const hl = p.highlight;
  list.push(
    { key: 'features-head', dividers: [], render: m => <Row marks={m} className={s.head}><Heading title={f.title} subtitle={f.subtitle} /></Row> },
    ...[0, 1].map(k => ({
      key: `features-${k}`, dividers: cols(3),
      render: (m: number[]) => (
        <Row marks={m} className={`${s.grid} ${s.g3}`}>
          {f.items.slice(k * 3, k * 3 + 3).map((it, j) => (
            <div key={it.title} className={s.cell}>
              <span className={s.cellNum} aria-hidden="true">{String(k * 3 + j + 1).padStart(2, '0')}</span>
              <span className={s.icon}><Icon name={it.icon} /></span>
              <h3 className={s.h3}>{it.title}</h3>
              <p className={s.text}>{it.text}</p>
            </div>
          ))}
        </Row>
      ),
    })),
    {
      key: 'highlight', dividers: [50],
      render: m => (
        <Row marks={m} className={`${s.grid} ${s.g2} ${s.split} ${s.reverse}`}>
          <div className={s.copy}>
            <Eyebrow>{hl.eyebrow}</Eyebrow>
            <Heading title={hl.title} subtitle={hl.subtitle} />
            <p className={s.lead}>{hl.text}</p>
            {hl.points && <ul className={s.points}>{hl.points.map(x => <li key={x}>{x}</li>)}</ul>}
            {hl.link && <div className={s.actions}><More link={hl.link} /></div>}
          </div>
          <div className={s.panel}><Mock mock={hl.mock} /></div>
        </Row>
      ),
    },
    {
      key: 'faq', dividers: [41.67],
      render: m => (
        <Row marks={m} as="section" label="Preguntas frecuentes" className={`${s.grid} ${s.faq}`}>
          <div className={s.faqHead}><Heading title="Preguntas" subtitle="frecuentes." /></div>
          <div className={s.faqList}>
            {p.faq.map((q, i) => (
              <details key={q.q} open={i === 0}>
                <summary>{q.q}</summary>
                <p>{q.a}</p>
              </details>
            ))}
          </div>
        </Row>
      ),
    },
    { key: 'related-head', dividers: [], render: m => <Row marks={m} className={s.head}><Heading title="Otros tipos" subtitle="de hosting." /></Row> },
    {
      key: 'related', dividers: cols(3),
      render: m => (
        <Row marks={m} className={`${s.grid} ${s.g3}`}>
          {related(p).map(r => (
            <Link key={r.path} href={r.path} className={`${s.card} ${tone(r.tone)}`}>
              <span className={s.cardArt}><img src={`/jelly/${r.card.jelly}.webp`} alt="" loading="lazy" /></span>
              <h3 className={s.h3}>{r.card.title}</h3>
              <p className={s.text}>{r.card.text}</p>
              <span className={s.cellLink}><span>Descubrir</span> <Arrow /></span>
            </Link>
          ))}
        </Row>
      ),
    },
    { key: 'cta', dividers: [], render: m => <Cta marks={m} cta={p.cta} jelly={p.card.jelly} /> },
  );

  return (
    <div className={`${s.page} ${tone(p.tone)}`}>
      <Subnav items={PAGE_TYPES} extra={USE_CASES} current={FAMILY[p.path]} currentExtra={p.path} />
      <Rails>{rows(list)}</Rails>
    </div>
  );
}

