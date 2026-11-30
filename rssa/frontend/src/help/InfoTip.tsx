import { useEffect, useRef, useState } from 'react';
import { TERM } from './glossary';

/** Small ⓘ button: hover (desktop) or tap (touch) shows a plain-language definition. */
export default function InfoTip({ id, text }: { id?: string; text?: string }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLSpanElement>(null);
  const t = id ? TERM[id] : undefined;
  const body = text ?? t?.short ?? '';
  useEffect(() => {
    if (!open) return;
    const off = (e: PointerEvent) => {
      if (!ref.current?.contains(e.target as Node)) setOpen(false);
    };
    window.addEventListener('pointerdown', off);
    return () => window.removeEventListener('pointerdown', off);
  }, [open]);
  if (!body) return null;
  return (
    <span
      className="infotip"
      ref={ref}
      onMouseEnter={() => setOpen(true)}
      onMouseLeave={() => setOpen(false)}
    >
      <button
        type="button"
        className="infotip-b"
        aria-label={t ? `What is ${t.term}?` : 'More information'}
        onClick={(e) => {
          e.preventDefault();
          e.stopPropagation();
          setOpen(!open);
        }}
      >
        i
      </button>
      {open && (
        <span className="infotip-pop" role="tooltip">
          {t && <b>{t.term}</b>}
          {body}
        </span>
      )}
    </span>
  );
}
