'use client';
// Lista editable de servidores DNS (de 2 a 7), con el atajo «Usar los de Cloudin».
import { useState } from 'react';
import { buttonClass } from '@/components/panel/ui';
import f from '@/components/panel/forms.module.css';
import { FieldError } from './DomainActionForm';
import s from './dominios.module.css';

export function NameserversFields({ initial, cloudin }: { initial: string[]; cloudin: readonly string[] }) {
  const [list, setList] = useState<string[]>(initial.length >= 2 ? initial : [...initial, '', ''].slice(0, Math.max(2, initial.length)));
  const set = (i: number, v: string) => setList(l => l.map((x, j) => (j === i ? v : x)));
  return (
    <fieldset className={f.form} style={{ border: 0, padding: 0, margin: 0 }}>
      <legend className={f.label}>Servidores DNS</legend>
      <ul className={s.nsList}>
        {list.map((ns, i) => (
          <li key={i} className={s.nsRow}>
            <input className={f.input} name="nameservers" value={ns} onChange={e => set(i, e.target.value)} aria-label={`Servidor DNS ${i + 1}`} autoComplete="off" spellCheck={false} placeholder={`ns${i + 1}.ejemplo.com`} />
            <button type="button" className={buttonClass('ghost', true)} onClick={() => setList(l => l.filter((_, j) => j !== i))} disabled={list.length <= 2} aria-label={`Quitar el servidor DNS ${i + 1}`}>Quitar</button>
          </li>
        ))}
      </ul>
      <FieldError name="nameservers" />
      <div className={f.actions}>
        <button type="button" className={buttonClass('secondary', true)} onClick={() => setList(l => [...l, ''])} disabled={list.length >= 7}>Añadir otro</button>
        <button type="button" className={buttonClass('ghost', true)} onClick={() => setList([...cloudin])}>Usar los de Cloudin</button>
      </div>
    </fieldset>
  );
}
