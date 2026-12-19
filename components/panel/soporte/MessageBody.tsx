import { renderMessage } from '@/server/soporte/rules';
import st from './soporte.module.css';

/**
 * Cuerpo de un mensaje de ticket pintado de forma segura: nunca `dangerouslySetInnerHTML`. El texto se
 * convierte a párrafos y líneas, y solo las URL http/https se convierten en enlaces (rel nofollow ugc).
 */
export function MessageBody({ message }: { message: string }) {
  const paragraphs = renderMessage(message);
  if (paragraphs.length === 0) return <p className={st.messageEmpty}>(Mensaje sin texto)</p>;
  return (
    <div className={st.messageBody}>
      {paragraphs.map((lines, p) => (
        <p key={p}>
          {lines.map((segments, l) => (
            <span key={l}>
              {l > 0 && <br />}
              {segments.map((seg, i) =>
                seg.type === 'link' ? (
                  <a key={i} href={seg.href} target="_blank" rel="noopener noreferrer nofollow ugc">{seg.text}</a>
                ) : (
                  <span key={i}>{seg.text}</span>
                ),
              )}
            </span>
          ))}
        </p>
      ))}
    </div>
  );
}
