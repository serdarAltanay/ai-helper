import { useEffect, useRef, useState, type ReactNode } from 'react';
import { IconSend, IconStop } from '../icons.tsx';

interface Props {
  /** Alt çubuğun solu: profil (sohbet) veya izin modu (ajan) seçimi. */
  controls?: ReactNode;
  /** Gönder düğmesinin solunda kısa durum metni. */
  status?: ReactNode;
  placeholder: string;
  hint: string;
  /** Gönderim engelli (ör. model sunucusu yok, klasör seçilmedi). */
  disabled?: boolean;
  streaming: boolean;
  /** Promise<false> dönerse (gönderilemedi) metin kutuya geri konur. */
  onSend: (text: string) => void | Promise<boolean>;
  onStop: () => void;
  autoFocus?: boolean;
}

export function Composer({ controls, status, placeholder, hint, disabled, streaming, onSend, onStop, autoFocus }: Props) {
  const [text, setText] = useState('');
  const ref = useRef<HTMLTextAreaElement>(null);

  // Metne ve pencere genişliğine göre otomatik yükseklik
  useEffect(() => {
    const fit = () => {
      const el = ref.current;
      if (!el) return;
      el.style.height = 'auto';
      el.style.height = `${Math.min(el.scrollHeight, 280)}px`;
    };
    fit();
    window.addEventListener('resize', fit);
    return () => window.removeEventListener('resize', fit);
  }, [text]);

  useEffect(() => {
    if (autoFocus) ref.current?.focus();
  }, [autoFocus]);

  const canSend = text.trim().length > 0 && !streaming && !disabled;

  function submit() {
    if (!canSend) return;
    const t = text.trim();
    setText('');
    const r = onSend(t);
    if (r instanceof Promise) void r.then((ok) => !ok && setText((cur) => cur || t));
  }

  return (
    <div className="composer-wrap">
      <div className="composer">
        <textarea
          ref={ref}
          rows={1}
          value={text}
          placeholder={placeholder}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault();
              submit();
            }
          }}
        />
        <div className="composer-bar">
          {controls}
          <span className="grow" />
          {status}
          {streaming ? (
            <button className="btn icon" title="Durdur" onClick={onStop}>
              <IconStop />
            </button>
          ) : (
            <button className="btn primary icon" title="Gönder (Enter)" disabled={!canSend} onClick={submit}>
              <IconSend />
            </button>
          )}
        </div>
      </div>
      <div className="composer-hint">{hint}</div>
    </div>
  );
}
