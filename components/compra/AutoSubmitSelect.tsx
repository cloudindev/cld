'use client';
// Selector que envía su formulario al cambiar (con botón visible si no hay JavaScript).
import { useEffect, useState } from 'react';
import s from './Checkout.module.css';

export function AutoSubmitSelect({ name, label, options, defaultValue }: { name: string; label: string; options: { value: string; label: string }[]; defaultValue: string }) {
  const [js, setJs] = useState(false);
  useEffect(() => setJs(true), []);
  return (
    <label className={s.field}>
      <span className={s.label}>{label}</span>
      <span className={s.inline}>
        <select className={s.select} name={name} defaultValue={defaultValue} onChange={e => e.currentTarget.form?.requestSubmit()}>
          {options.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
        </select>
        {!js && <button className={s.btnGhost} type="submit">Cambiar</button>}
      </span>
    </label>
  );
}
