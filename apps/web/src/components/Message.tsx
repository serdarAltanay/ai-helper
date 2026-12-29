import { memo, useEffect, useMemo, useRef, useState, type CSSProperties, type MouseEvent } from 'react';
import type { ChatSource, EkBilgisi, GorselAsamasi, GorselIstegi } from '@yonga/protocol';
import { kodDosyaAdi, renderMarkdown } from '../markdown.ts';
import { copyText, fmtBytes } from '../util.ts';
import { donusturIndir, dosyaIndir, ekIcerigi } from '../api.ts';
import { useGorselAdresi } from './Ekler.tsx';
import { IconCopy, IconDownload, IconEdit, IconFile, IconRefresh, IconTrash, IconX, Ucus } from '../icons.tsx';

export interface UiMessage {
  key: string;
  /** Sunucudaki kimlik (kaydedildikten sonra; düzenleme/silme için). */
  id?: number | null;
  role: 'user' | 'assistant';
  content: string;
  reasoning: string;
  backend: string | null;
  incomplete: boolean;
  /** Yanıt hâlâ akıyor. */
  streaming?: boolean;
  error?: string;
  /** Modele verilen doküman parçaları ([n] alıntıları). */
  sources?: ChatSource[] | null;
  sourceNote?: string | null;
  /** Kullanıcının eklediği görsel/belgeler ya da (asistan) üretilen görseller. */
  ekler?: EkBilgisi[];
  /** Kullanıcı mesajı görsel üretim isteğiyse ayarları. */
  gorselIstegi?: Omit<GorselIstegi, 'istem'> | null;
  /** Gateway'in bilgi notları (ör. görsel destekli model seçildi, belge kısaltıldı). */
  notlar?: string[];
  /** Görsel üretiminin son durumu (akış sırasında). */
  ilerleme?: { asama: GorselAsamasi; mesaj: string; adim: number | null; toplam: number | null } | null;
}

/** Mesaj işlemleri; verilmeyen işlemin düğmesi görünmez. */
export interface MesajIslemleri {
  duzenle?: (m: UiMessage, yeniMetin: string) => void;
  sil?: (m: UiMessage) => void;
  yenidenUret?: (m: UiMessage) => void;
  /** Bildirim (hata) gösterir. */
  bildir?: (msg: string, error?: boolean) => void;
}

const BOYUT_ETIKETI: Record<string, string> = { kare: 'kare', yatay: 'yatay', dikey: 'dikey', genis: 'geniş', kucuk: 'küçük' };

/** Yanıtta geçen [n] alıntıları; kod blokları ve satır içi kod sayılmaz ("buf[1]"). [1, 3] ve [2–4] biçimleri de. */
function alintiNumaralari(metin: string): Set<number> {
  const duz = metin.replace(/```[\s\S]*?(?:```|$)/g, ' ').replace(/`[^`\n]*`/g, ' ');
  const set = new Set<number>();
  for (const m of duz.matchAll(/\[(\d+(?:\s*[,;–-]\s*\d+)*)\]/g)) {
    for (const parca of m[1]!.split(/[,;]/)) {
      const [a = 0, b] = parca.split(/[–-]/).map((x) => Number(x.trim()));
      if (b !== undefined && b >= a && b - a <= 50) for (let i = a; i <= b; i++) set.add(i);
      else set.add(a);
    }
  }
  return set;
}

/**
 * Modele verilen doküman parçaları. Yanıtın alıntıladıkları ([n]) görünür; alıntılanmayanlar düğmenin arkasındadır:
 * yanıt onlara dayanmadığı hâlde altında listelenip öyleymiş gibi görünmesinler.
 */
function Sources({ sources, note, content }: { sources: ChatSource[]; note: string | null | undefined; content: string }) {
  const [open, setOpen] = useState<number | null>(null);
  const [digerleri, setDigerleri] = useState(false);
  const alintilar = useMemo(() => alintiNumaralari(content), [content]);
  const kullanilan = sources.filter((s) => alintilar.has(s.n));
  const diger = sources.filter((s) => !alintilar.has(s.n));
  const satir = (s: ChatSource, ek = '') => (
    <div key={s.n} className={`source${ek}${open === s.n ? ' open' : ''}`}>
      <button className="source-line" onClick={() => setOpen(open === s.n ? null : s.n)} aria-expanded={open === s.n}>
        <span className="source-n">[{s.n}]</span>
        <span className="source-doc">{s.documentName}</span>
        {s.pageFrom && (
          <span className="mono faint">
            s. {s.pageFrom}
            {s.pageTo && s.pageTo !== s.pageFrom ? `–${s.pageTo}` : ''}
          </span>
        )}
        <span className="source-heading">{s.heading}</span>
      </button>
      {open === s.n && <pre className="out">{s.text}</pre>}
    </div>
  );
  return (
    <div className="sources">
      <div className="sources-head">
        <span className="label">Kaynaklar</span>
        {!sources.length && <span className="faint" style={{ fontSize: 12.5 }}>Seçili koleksiyonlarda ilgili parça bulunamadı.</span>}
        {sources.length > 0 && !kullanilan.length && (
          <span className="faint" style={{ fontSize: 12.5 }}>Yanıt, bulunan parçalardan alıntı yapmadı.</span>
        )}
      </div>
      {note && <div className="notice" style={{ margin: '0 0 8px' }}>{note}</div>}
      {kullanilan.map((s) => satir(s))}
      {diger.length > 0 && (
        <>
          <button className="btn ghost sm sources-diger" onClick={() => setDigerleri(!digerleri)} aria-expanded={digerleri}>
            {digerleri ? 'Gizle' : `${kullanilan.length ? 'Alıntılanmayan' : 'Bulunan'} ${diger.length} parça`}
          </button>
          {digerleri && diger.map((s) => satir(s, ' diger'))}
        </>
      )}
    </div>
  );
}

// ---------------------------------------------------------------- kod bloğu önizleme

/** Önizlenen HTML ağ erişimi olmadan, yalıtılmış (kökensiz) çerçevede çalışır. */
const ONIZLEME_CSP =
  `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data: blob:; media-src data: blob:; style-src 'unsafe-inline'; script-src 'unsafe-inline'; font-src data:">`;

function onizlemeBelgesi(kod: string, dil: string): string {
  if (dil === 'svg' || (dil === 'xml' && /<svg[\s>]/i.test(kod))) {
    return `<!doctype html><html><head>${ONIZLEME_CSP}<style>html,body{margin:0;height:100%;background:#fff}body{display:grid;place-items:center}svg{max-width:100%;max-height:100%}</style></head><body>${kod.replace(/^\s*<\?xml[^>]*>/i, '')}</body></html>`;
  }
  const head = /<head[^>]*>/i.exec(kod);
  if (head) return kod.slice(0, head.index + head[0].length) + ONIZLEME_CSP + kod.slice(head.index + head[0].length);
  const doctype = /^\s*<!doctype[^>]*>/i.exec(kod);
  if (doctype) return `${doctype[0]}<head>${ONIZLEME_CSP}</head>${kod.slice(doctype[0].length)}`;
  return `<!doctype html><html><head>${ONIZLEME_CSP}<meta charset="utf-8"></head><body>${kod}</body></html>`;
}

function OnizlemePenceresi({ belge, onClose }: { belge: string; onClose: () => void }) {
  useEffect(() => {
    const k = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [onClose]);
  return (
    <div className="onizleme-arka" onClick={onClose}>
      <div className="onizleme" role="dialog" aria-label="Önizleme" onClick={(e) => e.stopPropagation()}>
        <div className="onizleme-bas">
          <span className="label">Önizleme</span>
          <span className="faint" style={{ fontSize: 12 }}>
            yalıtılmış çerçeve · ağ erişimi yok
          </span>
          <span className="grow" />
          <button className="btn ghost sm icon" onClick={onClose} title="Kapat (Esc)" aria-label="Kapat">
            <IconX />
          </button>
        </div>
        <iframe title="Önizleme" sandbox="allow-scripts allow-modals" srcDoc={belge} />
      </div>
    </div>
  );
}

export function AssistantBody({ content, bildir }: { content: string; bildir?: (msg: string, error?: boolean) => void }) {
  const html = useMemo(() => renderMarkdown(content), [content]);
  const [onizleme, setOnizleme] = useState<string | null>(null);

  async function onClick(e: MouseEvent<HTMLDivElement>) {
    const btn = (e.target as HTMLElement).closest<HTMLButtonElement>('[data-copy],[data-indir],[data-onizle],[data-excel]');
    if (!btn) return;
    const blok = btn.closest<HTMLElement>('.codeblock');
    const kod = blok?.querySelector('code')?.textContent ?? '';
    const dil = blok?.dataset.lang ?? '';
    if (btn.hasAttribute('data-copy')) {
      const ok = await copyText(kod);
      btn.textContent = ok ? 'Kopyalandı' : 'Kopyalanamadı';
      setTimeout(() => (btn.textContent = 'Kopyala'), 1500);
    } else if (btn.hasAttribute('data-indir')) {
      dosyaIndir(new Blob([kod], { type: 'text/plain;charset=utf-8' }), kodDosyaAdi(dil, kod));
    } else if (btn.hasAttribute('data-onizle')) {
      setOnizleme(onizlemeBelgesi(kod, dil));
    } else if (btn.hasAttribute('data-excel')) {
      try {
        await donusturIndir('xlsx', kod, 'tablo', dil === 'tsv' ? 'tsv' : 'csv');
      } catch (err) {
        bildir?.((err as Error).message, true);
      }
    }
  }

  return (
    <>
      <div className="prose" onClick={(e) => void onClick(e)} dangerouslySetInnerHTML={{ __html: html }} />
      {onizleme !== null && <OnizlemePenceresi belge={onizleme} onClose={() => setOnizleme(null)} />}
    </>
  );
}

// ---------------------------------------------------------------- ekler

function ekAciklamasi(e: EkBilgisi): string {
  const p: string[] = [];
  if (e.tur === 'gorsel' && e.genislik && e.yukseklik) p.push(`${e.genislik}×${e.yukseklik}`);
  if (e.sayfa) p.push(`${e.sayfa} sayfa`);
  if (e.tur === 'belge' && e.karakter) p.push(e.karakter >= 1000 ? `${Math.round(e.karakter / 1000)} bin karakter` : `${e.karakter} karakter`);
  p.push(fmtBytes(e.boyut));
  return p.join(' · ');
}

/** Eki indirir; olmazsa nedenini döndürür. */
function useIndir(e: EkBilgisi): { hata: string | null; indir: () => void } {
  const [hata, setHata] = useState<string | null>(null);
  return {
    hata,
    indir: () => {
      setHata(null);
      ekIcerigi(e.id).then(
        (b) => dosyaIndir(b, e.ad),
        (err: Error) => setHata(err.message),
      );
    },
  };
}

function EkGorseli({ ek }: { ek: EkBilgisi }) {
  const { url, hata } = useGorselAdresi(ek.id, () => ekIcerigi(ek.id));
  if (hata) return <EkBelgesi ek={{ ...ek, uyarilar: [hata, ...ek.uyarilar] }} />;
  return (
    <a className="ek-gorsel" href={url ?? undefined} target="_blank" rel="noreferrer" title={`${ek.ad} · ${ekAciklamasi(ek)}`}>
      {url && <img src={url} alt={ek.ad} />}
    </a>
  );
}

function EkBelgesi({ ek }: { ek: EkBilgisi }) {
  const { hata, indir } = useIndir(ek);
  const uyarilar = hata ? [hata, ...ek.uyarilar] : ek.uyarilar;
  return (
    <button type="button" className="ek-belge" onClick={indir} title={[`${ek.ad} — indir`, ...uyarilar].join('\n')}>
      <IconFile />
      <span className="ek-ad">{ek.ad}</span>
      <span className="ek-bilgi">{ekAciklamasi(ek)}</span>
      {uyarilar.length > 0 && <span className="ek-uyari">!</span>}
    </button>
  );
}

export function EkListesi({ ekler }: { ekler: EkBilgisi[] }) {
  if (!ekler.length) return null;
  return <div className="ek-listesi">{ekler.map((e) => (e.tur === 'gorsel' ? <EkGorseli key={e.id} ek={e} /> : <EkBelgesi key={e.id} ek={e} />))}</div>;
}

function UretilenGorsel({ ek }: { ek: EkBilgisi }) {
  const { url, hata } = useGorselAdresi(ek.id, () => ekIcerigi(ek.id));
  const { hata: indirmeHatasi, indir } = useIndir(ek);
  return (
    <figure className="uretilen">
      {url && (
        <a href={url} target="_blank" rel="noreferrer" title="Tam boyutta aç">
          <img src={url} alt="Üretilen görsel" />
        </a>
      )}
      {(hata ?? indirmeHatasi) && <div className="faint">Görsel alınamadı: {hata ?? indirmeHatasi}</div>}
      <figcaption>
        <span className="mono faint">
          {ek.genislik}×{ek.yukseklik} · {fmtBytes(ek.boyut)}
        </span>
        <button type="button" className="btn ghost sm" onClick={indir}>
          <IconDownload /> İndir
        </button>
      </figcaption>
    </figure>
  );
}

function UretilenGorseller({ ekler }: { ekler: EkBilgisi[] }) {
  return (
    <>
      {ekler.map((e) => (
        <UretilenGorsel key={e.id} ek={e} />
      ))}
    </>
  );
}

function Ilerleme({ i }: { i: NonNullable<UiMessage['ilerleme']> }) {
  const oran = i.adim !== null && i.toplam ? i.adim / i.toplam : null;
  return (
    <div className="gorsel-ilerleme">
      <div className="gorsel-ilerleme-metin">
        <span>{i.mesaj}</span>
        {oran !== null && (
          <span className="mono faint">
            {i.adim}/{i.toplam}
          </span>
        )}
      </div>
      {oran === null ? (
        <Ucus />
      ) : (
        <div className="cubuk" style={{ '--oran': Math.min(1, oran) } as CSSProperties}>
          <span className="ucak" />
        </div>
      )}
    </div>
  );
}

// ---------------------------------------------------------------- işlem düğmeleri

function KopyalaDugmesi({ metin }: { metin: string }) {
  const [durum, setDurum] = useState<'' | 'ok' | 'hata'>('');
  return (
    <button
      className="btn ghost sm"
      title="Panoya kopyala"
      onClick={async () => {
        setDurum((await copyText(metin)) ? 'ok' : 'hata');
        setTimeout(() => setDurum(''), 1500);
      }}
    >
      <IconCopy /> {durum === 'ok' ? 'Kopyalandı' : durum === 'hata' ? 'Kopyalanamadı' : 'Kopyala'}
    </button>
  );
}

const TABLO_VAR = /^\s*\|.*\|\s*$\n^\s*\|?\s*:?-{3,}/m;

function DuzenlemeKutusu({ baslangic, onKaydet, onVazgec }: { baslangic: string; onKaydet: (t: string) => void; onVazgec: () => void }) {
  const [metin, setMetin] = useState(baslangic);
  const ref = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.focus();
    el.setSelectionRange(el.value.length, el.value.length);
  }, []);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 360)}px`;
  }, [metin]);
  const kaydet = () => metin.trim() && onKaydet(metin.trim());
  return (
    <div className="duzenleme">
      <textarea
        ref={ref}
        value={metin}
        onChange={(e) => setMetin(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Escape') onVazgec();
          if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
            e.preventDefault();
            kaydet();
          }
        }}
      />
      <div className="duzenleme-alt">
        <span className="faint" style={{ fontSize: 11.5 }}>
          Gönderince bu sorudan sonraki mesajlar silinir ve yeni yanıt üretilir.
        </span>
        <span className="grow" />
        <button className="btn sm" onClick={onVazgec}>
          Vazgeç
        </button>
        <button className="btn sm primary" disabled={!metin.trim()} onClick={kaydet}>
          Gönder
        </button>
      </div>
    </div>
  );
}

interface Props {
  m: UiMessage;
  islemler?: MesajIslemleri;
  /** Bir yanıt akarken işlemler kapalıdır. */
  mesgul?: boolean;
  /** Sohbetin son asistan mesajı mı (yeniden üret yalnızca onda). */
  son?: boolean;
}

export const Message = memo(function Message({ m, islemler, mesgul, son }: Props) {
  const [duzenleniyor, setDuzenleniyor] = useState(false);
  const ekler = m.ekler ?? [];

  if (m.role === 'user') {
    return (
      <div className="turn turn-user">
        <div className="user-col">
          <EkListesi ekler={ekler} />
          {duzenleniyor ? (
            <DuzenlemeKutusu
              baslangic={m.content}
              onVazgec={() => setDuzenleniyor(false)}
              onKaydet={(t) => {
                setDuzenleniyor(false);
                islemler?.duzenle?.(m, t);
              }}
            />
          ) : (
            m.content && (
              <div className="user-msg">
                {m.gorselIstegi && <span className="gorsel-istek-etiket">görsel · {BOYUT_ETIKETI[m.gorselIstegi.boyut ?? 'kare'] ?? m.gorselIstegi.boyut}</span>}
                {m.content}
              </div>
            )
          )}
          {!duzenleniyor && islemler && (
            <div className="msg-actions">
              {m.content && <KopyalaDugmesi metin={m.content} />}
              {islemler.duzenle && (
                <button className="btn ghost sm" disabled={mesgul} title="Soruyu düzenleyip yeniden gönder" onClick={() => setDuzenleniyor(true)}>
                  <IconEdit /> Düzenle
                </button>
              )}
              {islemler.sil && (
                <button className="btn ghost sm danger" disabled={mesgul} title="Soruyu ve yanıtını sil" onClick={() => islemler.sil!(m)}>
                  <IconTrash /> Sil
                </button>
              )}
            </div>
          )}
        </div>
      </div>
    );
  }

  const waiting = m.streaming && !m.content && !m.reasoning && !m.ilerleme;
  const uretilen = ekler.filter((e) => e.uretilen);
  return (
    <div className="turn">
      <div className="asst-head">
        {m.streaming && !m.ilerleme ? <Ucus /> : <span className="sq" />}
        <span className="label">{m.backend ?? (waiting ? 'bağlanıyor' : 'asistan')}</span>
      </div>

      {(m.notlar ?? []).map((n, i) => (
        <div key={i} className="notice bilgi">
          {n}
        </div>
      ))}

      {m.ilerleme && m.streaming && <Ilerleme i={m.ilerleme} />}

      {m.reasoning && (
        <details className="reasoning" open={m.streaming && !m.content}>
          <summary className="label">Düşünme · {m.reasoning.length} karakter</summary>
          <div className="reasoning-body">{m.reasoning}</div>
        </details>
      )}

      {uretilen.length > 0 && <UretilenGorseller ekler={uretilen} />}

      {m.content && <AssistantBody content={m.content} bildir={islemler?.bildir} />}

      {m.sources && !m.streaming && <Sources sources={m.sources} note={m.sourceNote} content={m.content} />}

      {m.error && <div className="notice error">{m.error}</div>}
      {!m.error && m.incomplete && !m.streaming && <div className="notice">Yanıt yarıda kesildi. Yeniden üretebilirsiniz.</div>}

      {!m.streaming && islemler && (
        <div className="msg-actions">
          {m.content && <KopyalaDugmesi metin={m.content} />}
          {son && islemler.yenidenUret && (
            <button className="btn ghost sm" disabled={mesgul} title="Aynı soruya yeni yanıt üret" onClick={() => islemler.yenidenUret!(m)}>
              <IconRefresh /> Yeniden üret
            </button>
          )}
          {m.content && !uretilen.length && (
            <button
              className="btn ghost sm"
              title="Yanıtı Word belgesi (.docx) olarak indir"
              onClick={() => donusturIndir('docx', m.content, 'yanit').catch((err: Error) => islemler.bildir?.(err.message, true))}
            >
              <IconDownload /> Word
            </button>
          )}
          {TABLO_VAR.test(m.content) && (
            <button
              className="btn ghost sm"
              title="Yanıttaki tabloları Excel dosyası (.xlsx) olarak indir"
              onClick={() => donusturIndir('xlsx', m.content, 'tablolar', 'markdown').catch((err: Error) => islemler.bildir?.(err.message, true))}
            >
              <IconDownload /> Excel
            </button>
          )}
          {islemler.sil && (
            <button className="btn ghost sm danger" disabled={mesgul} title="Bu yanıtı sil" onClick={() => islemler.sil!(m)}>
              <IconTrash /> Sil
            </button>
          )}
        </div>
      )}
    </div>
  );
});
