'use client';
import { useId, useState } from 'react';
import { Paperclip } from 'lucide-react';
import f from '@/components/panel/forms.module.css';
import { ATTACHMENT_ACCEPT, ATTACHMENT_HELP, ATTACHMENT_LIMITS, extensionOf } from '@/server/soporte/limits';
import st from './soporte.module.css';

function size(bytes: number): string {
  return bytes < 1024 * 1024 ? `${Math.max(1, Math.round(bytes / 1024))} KB` : `${(bytes / (1024 * 1024)).toLocaleString('es-ES', { maximumFractionDigits: 1 })} MB`;
}

/** Comprobación previa en el navegador (la de verdad la repite el servidor). */
function precheck(files: File[]): string | null {
  if (files.length > ATTACHMENT_LIMITS.maxFiles) return `Puedes adjuntar como máximo ${ATTACHMENT_LIMITS.maxFiles} archivos.`;
  let total = 0;
  for (const file of files) {
    if (!(ATTACHMENT_LIMITS.extensions as readonly string[]).includes(extensionOf(file.name))) return `«${file.name}»: ese tipo de archivo no se admite.`;
    if (file.size > ATTACHMENT_LIMITS.maxFileBytes) return `«${file.name}» pesa más de 2 MB.`;
    total += file.size;
  }
  return total > ATTACHMENT_LIMITS.maxTotalBytes ? 'Los adjuntos pasan de 3 MB en total.' : null;
}

export function AttachmentInput({ serverError, disabled }: { serverError?: string; disabled?: boolean }) {
  const id = useId();
  const [files, setFiles] = useState<File[]>([]);
  const [localError, setLocalError] = useState<string | null>(null);
  const error = localError ?? serverError;
  return (
    <div className={f.field}>
      <label htmlFor={id} className={f.label}>
        Adjuntos <span className={st.optional}>(opcional)</span>
      </label>
      <div className={st.fileBox}>
        <Paperclip size={16} aria-hidden="true" />
        <input
          id={id}
          name="attachments"
          type="file"
          multiple
          accept={ATTACHMENT_ACCEPT}
          disabled={disabled}
          className={st.fileInput}
          aria-describedby={`${id}-help${error ? ` ${id}-error` : ''}`}
          aria-invalid={error ? true : undefined}
          onChange={e => {
            const list = Array.from(e.currentTarget.files ?? []);
            setFiles(list);
            const problem = precheck(list);
            setLocalError(problem);
            e.currentTarget.setCustomValidity(problem ?? '');
          }}
        />
      </div>
      {files.length > 0 && (
        <ul className={st.fileList} aria-label="Archivos elegidos">
          {files.map(file => (
            <li key={`${file.name}-${file.size}`}>
              <span className={st.fileName}>{file.name}</span> <span className={st.fileSize}>{size(file.size)}</span>
            </li>
          ))}
        </ul>
      )}
      <p id={`${id}-help`} className={f.help}>{ATTACHMENT_HELP} No envíes contraseñas en los adjuntos.</p>
      {error && <p id={`${id}-error`} className={f.error} role="alert">{error}</p>}
    </div>
  );
}
