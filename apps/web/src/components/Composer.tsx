import { useEffect, useRef, useState, type ReactNode } from 'react';
import { IconClip, IconSend, IconStop } from '../icons.tsx';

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
  /** Verilirse dosya eklenebilir: ek düğmesi, yapıştırma (Ctrl+V) ve sürükle-bırak. */
  onFiles?: (files: File[]) => void;
  /** Metin kutusunun üstünde gösterilecek ekler. */
  ekler?: ReactNode;
  /** Metin boşken de gönderilebilir (ör. yalnızca ek var). */
  bosGonderilebilir?: boolean;
  /** Gönderim geçici olarak bekliyor (ör. ekler yükleniyor); düğmenin üstünde neden gösterilir. */
  bekletme?: string | null;
  /** Ek düğmesinin ipucu. */
  ekIpucu?: string;
}

export function Composer({
  controls,
  status,
  placeholder,
  hint,
  disabled,
  streaming,
  onSend,
  onStop,
  autoFocus,
  onFiles,
  ekler,
  bosGonderilebilir,
  bekletme,
  ekIpucu,
}: Props) {
  const [text, setText] = useState('');
  const [surukle, setSurukle] = useState(false);
  const ref = useRef<HTMLTextAreaElement>(null);
  const dosyaRef = useRef<HTMLInputElement>(null);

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

  const canSend = (text.trim().length > 0 || !!bosGonderilebilir) && !streaming && !disabled && !bekletme;

  function submit() {
    if (!canSend) return;
    const t = text.trim();
    setText('');
    const r = onSend(t);
    if (r instanceof Promise) void r.then((ok) => !ok && setText((cur) => cur || t));
  }

  const dosyaVar = (dt: DataTransfer | null) => !!dt && Array.from(dt.types).includes('Files');

  return (
    <div className="composer-wrap">
      <div
        className={`composer${surukle ? ' surukle' : ''}`}
        onDragOver={
          onFiles
            ? (e) => {
                if (!dosyaVar(e.dataTransfer)) return;
                e.preventDefault();
                e.dataTransfer.dropEffect = 'copy';
                setSurukle(true);
              }
            : undefined
        }
        onDragLeave={onFiles ? (e) => !e.currentTarget.contains(e.relatedTarget as Node | null) && setSurukle(false) : undefined}
        onDrop={
          onFiles
            ? (e) => {
                if (!dosyaVar(e.dataTransfer)) return;
                e.preventDefault();
                setSurukle(false);
                const files = Array.from(e.dataTransfer.files);
                if (files.length) onFiles(files);
              }
            : undefined
        }
      >
        {ekler}
        <textarea
          ref={ref}
          rows={1}
          value={text}
          placeholder={placeholder}
          onChange={(e) => setText(e.target.value)}
          onPaste={
            onFiles
              ? (e) => {
                  const files = Array.from(e.clipboardData.files);
                  if (!files.length) return;
                  // Panoda hem metin hem görsel olabilir (ör. ofis programından kopyalanan tablo): metin varsa metni yapıştır
                  if (e.clipboardData.getData('text/plain') && !files.every((f) => f.type.startsWith('image/'))) return;
                  e.preventDefault();
                  onFiles(files);
                }
              : undefined
          }
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault();
              submit();
            }
          }}
        />
        <div className="composer-bar">
          <div className="composer-controls">
            {onFiles && (
              <>
                <button
                  type="button"
                  className="btn ghost sm icon"
                  title={ekIpucu ?? 'Dosya ekle: görsel, PDF, Word, Excel, kaynak kodu… (yapıştırma ve sürükle-bırak da olur)'}
                  aria-label="Dosya ekle"
                  disabled={streaming}
                  onClick={() => dosyaRef.current?.click()}
                >
                  <IconClip />
                </button>
                <input
                  ref={dosyaRef}
                  type="file"
                  multiple
                  hidden
                  onChange={(e) => {
                    const files = Array.from(e.target.files ?? []);
                    e.target.value = '';
                    if (files.length) onFiles(files);
                  }}
                />
              </>
            )}
            {controls}
          </div>
          {bekletme ? (
            <span className="faint mono" style={{ fontSize: 11.5 }}>
              {bekletme}
            </span>
          ) : (
            status
          )}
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
