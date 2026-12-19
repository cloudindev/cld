'use client';
// Botón de envío que se desactiva mientras la Server Action está en curso (evita dobles envíos).
import { useFormStatus } from 'react-dom';
import s from './Checkout.module.css';

export function SubmitButton({ children, pendingText, variant = 'primary', block, disabled, ariaLabel }: { children: React.ReactNode; pendingText?: string; variant?: 'primary' | 'small' | 'ghost' | 'link'; block?: boolean; disabled?: boolean; ariaLabel?: string }) {
  const { pending } = useFormStatus();
  const cls = variant === 'small' ? s.btnSmall : variant === 'ghost' ? s.btnGhost : variant === 'link' ? s.linkButton : `${s.btn} ${block ? s.btnBlock : ''}`;
  return (
    <button className={cls} type="submit" disabled={pending || disabled} aria-disabled={pending || disabled} aria-label={ariaLabel}>
      {pending && pendingText ? pendingText : children}
    </button>
  );
}
