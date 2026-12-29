import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { DosyaOnerisi } from '@yonga/protocol';
import { IconClip, IconFile, IconFolder, IconSend, IconStop } from '../icons.tsx';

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
  /** Verilirse metinde @ yazınca proje dosyaları önerilir. */
  bahset?: (sorgu: string) => Promise<DosyaOnerisi[]>;
}

/** İmlecin hemen solundaki, yazılmakta olan @ anması: `@src/ua` ya da `@"yeni kla`. */
const ANMA_RE = /(?:^|[\s([{"'])@(?:"([^"\n]*)|([^\s"@]*))$/;

interface Oneri {
  /** @ işaretinin metindeki yeri. */
  bas: number;
  liste: DosyaOnerisi[];
  /** Seçili satır; -1: Enter mesajı gönderir (klasör seçildikten sonra). */
  aktif: number;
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
  bahset,
}: Props) {
  const [text, setText] = useState('');
  const [surukle, setSurukle] = useState(false);
  const [oneri, setOneri] = useState<Oneri | null>(null);
  const aramaNo = useRef(0);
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

  /** İmleç bir @ anmasının içindeyse önerileri getirir, değilse kapatır. */
  function onerileriYenile(el: HTMLTextAreaElement, aktif = 0) {
    if (!bahset) return;
    const no = ++aramaNo.current;
    const m = el.selectionStart === el.selectionEnd ? ANMA_RE.exec(el.value.slice(0, el.selectionStart)) : null;
    if (!m) {
      setOneri(null);
      return;
    }
    const sorgu = m[1] ?? m[2] ?? '';
    const bas = el.selectionStart - sorgu.length - (m[1] !== undefined ? 2 : 1);
    bahset(sorgu)
      .then((liste) => {
        if (no === aramaNo.current) setOneri(liste.length ? { bas, liste, aktif } : null);
      })
      .catch(() => no === aramaNo.current && setOneri(null));
  }

  function onerileriKapat() {
    aramaNo.current++;
    setOneri(null);
  }

  function metniYaz(yeni: string, imlec: number, sonra?: (el: HTMLTextAreaElement) => void) {
    setText(yeni);
    requestAnimationFrame(() => {
      const el = ref.current;
      if (!el) return;
      el.focus();
      el.setSelectionRange(imlec, imlec);
      sonra?.(el);
    });
  }

  /** Dosya: yol yazılır, öneri kapanır. Klasör: yol yazılır, içindekiler önerilir. */
  function oneriSec(s: DosyaOnerisi) {
    const el = ref.current;
    if (!el || !oneri) return;
    const tirnak = /[\s"'“”‘’`]/.test(s.yol);
    const yazi = tirnak ? (s.klasor ? `@"${s.yol}` : `@"${s.yol}" `) : s.klasor ? `@${s.yol}` : `@${s.yol} `;
    const kalan = text.slice(el.selectionStart);
    const yeni = text.slice(0, oneri.bas) + yazi + (yazi.endsWith(' ') ? kalan.replace(/^ /, '') : kalan);
    onerileriKapat();
    metniYaz(yeni, oneri.bas + yazi.length, s.klasor ? (e) => onerileriYenile(e, -1) : undefined);
  }

  function anmaBaslat() {
    const el = ref.current;
    if (!el) return;
    const yer = el.selectionStart;
    const ek = /[^\s([{"']$/.test(text.slice(0, yer)) ? ' @' : '@';
    metniYaz(text.slice(0, yer) + ek + text.slice(el.selectionEnd), yer + ek.length, (e) => onerileriYenile(e));
  }

  function submit() {
    if (!canSend) return;
    const t = text.trim();
    onerileriKapat();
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
        {oneri && (
          <div className="oneri" role="listbox" id="anma-onerileri" aria-label="Proje dosyaları">
            {oneri.liste.map((s, i) => (
              <button
                key={s.yol}
                type="button"
                role="option"
                id={`anma-${i}`}
                aria-selected={i === oneri.aktif}
                className={i === oneri.aktif ? 'on' : ''}
                // Odak metin kutusunda kalsın
                onMouseDown={(e) => e.preventDefault()}
                onMouseMove={() => i !== oneri.aktif && setOneri({ ...oneri, aktif: i })}
                onClick={() => oneriSec(s)}
              >
                {s.klasor ? <IconFolder size={13} /> : <IconFile size={13} />}
                <span className="oneri-ad">{s.yol.replace(/\/$/, '').split('/').pop()}</span>
                <span className="oneri-yol">{s.yol}</span>
              </button>
            ))}
            <div className="oneri-ipucu">
              {oneri.aktif < 0 ? 'Enter: klasörün listesiyle gönder · ↓: içinden seç' : '↑↓ seç · Enter ekle · Esc kapat · satır aralığı: @dosya#10-40'}
            </div>
          </div>
        )}
        {ekler}
        <textarea
          ref={ref}
          rows={1}
          value={text}
          placeholder={placeholder}
          aria-controls={oneri ? 'anma-onerileri' : undefined}
          aria-activedescendant={oneri && oneri.aktif >= 0 ? `anma-${oneri.aktif}` : undefined}
          onChange={(e) => {
            setText(e.target.value);
            onerileriYenile(e.target);
          }}
          onClick={(e) => onerileriYenile(e.currentTarget)}
          onKeyUp={(e) => (e.key === 'ArrowLeft' || e.key === 'ArrowRight' || e.key === 'Home' || e.key === 'End') && onerileriYenile(e.currentTarget)}
          onBlur={onerileriKapat}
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
            if (oneri && !e.nativeEvent.isComposing) {
              const n = oneri.liste.length;
              if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
                e.preventDefault();
                const yeni = e.key === 'ArrowDown' ? oneri.aktif + 1 : oneri.aktif - 1;
                setOneri({ ...oneri, aktif: yeni >= n ? 0 : yeni < 0 ? n - 1 : yeni });
                return;
              }
              if (e.key === 'Escape') {
                e.preventDefault();
                onerileriKapat();
                return;
              }
              if ((e.key === 'Tab' || (e.key === 'Enter' && oneri.aktif >= 0)) && !e.shiftKey) {
                e.preventDefault();
                oneriSec(oneri.liste[Math.max(0, oneri.aktif)]!);
                return;
              }
            }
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
            {bahset && (
              <button
                type="button"
                className="btn ghost sm icon anma-dugmesi"
                title="Projeden dosya ya da klasör ekle (@)"
                aria-label="Projeden dosya ekle"
                disabled={streaming}
                onMouseDown={(e) => e.preventDefault()}
                onClick={anmaBaslat}
              >
                @
              </button>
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
