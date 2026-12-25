/* eslint-disable @next/next/no-img-element -- piezas de gominola decorativas, ya en webp y de tamaño fijo */
// Ilustraciones de los paneles de color (al estilo de aside.com): una mini interfaz del producto con un bocadillo
// negro y el cursor de «Cloudin». Son decorativas (aria-hidden); las animaciones solo corren sin «movimiento
// reducido». Los datos que se ven (dominios, pedidos, cifras) son de ejemplo.
import type { Mock as MockData } from '@/content/hosting';
import m from './Mock.module.css';

const Check = () => <svg viewBox="0 0 16 16" width="13" height="13" aria-hidden="true"><path d="m3.5 8.3 2.8 2.7 6.2-6.3" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" /></svg>;
const Lock = () => <svg viewBox="0 0 16 16" width="11" height="11" aria-hidden="true"><rect x="3.5" y="7" width="9" height="7" rx="1.6" fill="currentColor" /><path d="M5.5 7V5.3a2.5 2.5 0 0 1 5 0V7" fill="none" stroke="currentColor" strokeWidth="1.6" /></svg>;

function Bubble({ text }: { text?: string }) {
  return text ? <p className={m.bubble}>{text}</p> : null;
}
function Cursor({ className = '' }: { className?: string }) {
  return (
    <span className={`${m.cursor} ${className}`}>
      <svg viewBox="0 0 32 32" width="34" height="34"><path d="M5 3.5 27 13l-9.6 3.2L13.6 26Z" fill="#14b8a6" stroke="#fff" strokeWidth="2.2" strokeLinejoin="round" /></svg>
      <span className={m.cursorLabel}>Cloudin</span>
    </span>
  );
}

export function Mock({ mock }: { mock: MockData }) {
  return <div className={`${m.scene} ${m[mock.kind]}`} aria-hidden="true">{body(mock)}</div>;
}

function body(mock: MockData) {
  switch (mock.kind) {
    case 'web':
      return (
        <>
          <Bubble text={mock.bubble} />
          <div className={`${m.card} ${m.browser}`}>
            <div className={m.chrome}><i /><i /><i /><span className={m.url}><Lock /> tunegocio.com</span></div>
            <div className={m.site}>
              <div className={m.siteNav}><b /><span /><span /><span /></div>
              <div className={m.siteHero}>
                <div className={m.siteCopy}><span style={{ width: '82%' }} /><span style={{ width: '58%' }} /><em /></div>
                <div className={m.siteImg} />
              </div>
              <div className={m.siteTiles}><span /><span /><span /></div>
            </div>
            <p className={`${m.toast} ${m.t1}`}><Check /> Certificado SSL activo</p>
            <p className={`${m.toast} ${m.t2}`}><Check /> Copia de hoy · 03:00</p>
          </div>
          <Cursor className={m.cWeb} />
        </>
      );
    case 'vps':
      return (
        <>
          <Bubble text={mock.bubble} />
          <div className={`${m.card} ${m.term}`}>
            <div className={m.chrome}><i /><i /><i /><span className={m.termTitle}>admin@tu-vps</span></div>
            <div className={m.termBody}>
              <p className={m.ln} style={{ ['--d' as string]: 0 }}><b>$</b> ssh admin@tu-vps</p>
              <p className={`${m.ln} ${m.dim}`} style={{ ['--d' as string]: 1 }}>Conectado a tu-vps</p>
              <p className={m.ln} style={{ ['--d' as string]: 2 }}><b>$</b> docker compose up -d</p>
              <p className={`${m.ln} ${m.ok}`} style={{ ['--d' as string]: 3 }}>✓ web&nbsp;&nbsp;&nbsp;iniciado</p>
              <p className={`${m.ln} ${m.ok}`} style={{ ['--d' as string]: 4 }}>✓ api&nbsp;&nbsp;&nbsp;iniciado</p>
              <p className={`${m.ln} ${m.ok}`} style={{ ['--d' as string]: 5 }}>✓ db&nbsp;&nbsp;&nbsp;&nbsp;iniciado</p>
              <p className={m.ln} style={{ ['--d' as string]: 6 }}><b>$</b> <span className={m.caret} /></p>
            </div>
          </div>
          <div className={`${m.card} ${m.res}`}>
            <p className={m.resTitle}>Recursos</p>
            {[['CPU', '4 vCore', 24], ['Memoria', '3,1 / 8 GB', 39], ['Disco', '66 / 160 GB', 41]].map(([k, v, p]) => (
              <div key={k as string} className={m.meter}>
                <span>{k}</span><span>{v}</span>
                <i><b style={{ width: `${p}%` }} /></i>
              </div>
            ))}
          </div>
          <Cursor className={m.cVps} />
        </>
      );
    case 'ia':
      return (
        <>
          <div className={`${m.card} ${m.chat}`}>
            <div className={m.chatHead}><span className={m.gpu}>GPU</span><span>Tu modelo · en tu servidor</span><span className={m.private}><i /> Privado</span></div>
            <div className={m.chatBody}>
              <p className={m.me}>{mock.bubble}</p>
              <div className={m.bot}>
                <p className={m.botLn} style={{ ['--d' as string]: 0 }}><b>1.</b> Duración de 12 meses</p>
                <p className={m.botLn} style={{ ['--d' as string]: 1 }}><b>2.</b> Renovación automática</p>
                <p className={m.botLn} style={{ ['--d' as string]: 2 }}><b>3.</b> Preaviso de 30 días</p>
              </div>
              <p className={m.typing}><i /><i /><i /></p>
            </div>
            <p className={m.chatFoot}><Lock /> Tus datos no salen de este servidor</p>
          </div>
          <Cursor className={m.cIa} />
        </>
      );
    case 'wordpress':
      return (
        <>
          <Bubble text={mock.bubble} />
          <div className={`${m.card} ${m.wp}`}>
            <div className={m.wpHead}><span className={m.wpLogo}>W</span><span>Escritorio</span></div>
            <div className={m.wpBody}>
              <div className={m.ring}><svg viewBox="0 0 120 120"><circle cx="60" cy="60" r="50" /><circle className={m.ringVal} cx="60" cy="60" r="50" /></svg><b>98</b><span>Velocidad</span></div>
              <ul className={m.checks}>
                {['SSL activo', 'Copia de seguridad de hoy', 'Plugins actualizados', 'Base de datos MySQL'].map((t, i) => (
                  <li key={t} style={{ ['--d' as string]: i }}><Check /> {t}</li>
                ))}
              </ul>
            </div>
          </div>
          <Cursor className={m.cWp} />
        </>
      );
    case 'woocommerce':
      return (
        <>
          <Bubble text={mock.bubble} />
          <div className={`${m.card} ${m.woo}`}>
            <div className={m.wooHead}><div><span>Pedidos de hoy</span><b>12</b></div><span className={m.up}>+3 en la última hora</span></div>
            <ul className={m.orders}>
              {[['#1043', 'Maceta de cerámica', '49,90 €'], ['#1042', 'Pack de plantas', '23,50 €'], ['#1041', 'Kit de riego', '112,00 €']].map(([n, p, a], i) => (
                <li key={n} style={{ ['--d' as string]: i }}><span className={m.oNum}>{n}</span><span className={m.oName}>{p}</span><span className={m.oAmt}>{a}</span><span className={m.paid}>Pagado</span></li>
              ))}
            </ul>
          </div>
          <Cursor className={m.cWoo} />
        </>
      );
    case 'node':
      return (
        <>
          <Bubble text={mock.bubble} />
          <div className={`${m.card} ${m.deploy}`}>
            <div className={m.chrome}><i /><i /><i /><span className={m.termTitle}>despliegue</span></div>
            <div className={m.termBody}>
              <p className={m.ln} style={{ ['--d' as string]: 0 }}><b>$</b> git push produccion main</p>
              <p className={`${m.ln} ${m.dim}`} style={{ ['--d' as string]: 1 }}>→ Instalando dependencias <span className={m.ok}>✓</span></p>
              <p className={`${m.ln} ${m.dim}`} style={{ ['--d' as string]: 2 }}>→ Compilando <span className={m.ok}>✓</span></p>
              <p className={`${m.ln} ${m.dim}`} style={{ ['--d' as string]: 3 }}>→ Reiniciando la app <span className={m.ok}>✓</span></p>
              <p className={`${m.ln} ${m.ok}`} style={{ ['--d' as string]: 4 }}>● Escuchando en el puerto 3000</p>
            </div>
          </div>
          <p className={m.live}><i /> api.tudominio.com</p>
          <Cursor className={m.cNode} />
        </>
      );
    case 'migration':
      return (
        <div className={`${m.card} ${m.mig}`}>
          <div className={m.migRow}>
            <div className={m.srv}><span className={m.srvIcon} /><span>Tu hosting actual</span></div>
            <div className={m.wire}><i /></div>
            <div className={`${m.srv} ${m.srvNew}`}><span className={m.srvIcon} /><span>Cloudin</span></div>
          </div>
          <div className={m.progress}><b /></div>
          <ul className={m.checks}>
            {['Archivos copiados', 'Bases de datos copiadas', 'Todo comprobado'].map((t, i) => <li key={t} style={{ ['--d' as string]: i }}><Check /> {t}</li>)}
          </ul>
          <p className={m.ready}>Lista para apuntar tu dominio</p>
        </div>
      );
    case 'stats':
      return (
        <div className={m.statList}>
          {mock.stats?.map(st => <div key={st.label}><b>{st.value}</b><span>{st.label}</span></div>)}
        </div>
      );
    case 'jelly':
      return (
        <>
          <Bubble text={mock.bubble} />
          <img className={m.jellyImg} src={`/jelly/${mock.jelly}.webp`} alt="" loading="lazy" />
          <span className={m.jellyShadow} />
        </>
      );
    case 'stack':
      return (
        <>
          <figure className={`${m.piece} ${m.pChip}`}><img src="/jelly/chip.webp" alt="" /><figcaption>IA</figcaption></figure>
          <figure className={`${m.piece} ${m.pCloud}`}><img src="/jelly/cloud.webp" alt="" /><figcaption>VPS</figcaption></figure>
          <figure className={`${m.piece} ${m.pWeb}`}><img src="/jelly/web.webp" alt="" /><figcaption>Web</figcaption></figure>
        </>
      );
  }
}
