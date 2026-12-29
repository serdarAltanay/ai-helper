// Gönderilmeyi bekleyen ekler: sohbet ve ajan aynı kutuyu kullanır, yalnızca yüklendikleri yer farklıdır
// (sohbette Gateway, ajanda bu bilgisayardaki yerel ajan).
import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { AgentEk } from '@yonga/protocol';
import { agentApi } from '../api.ts';
import { ekHazirla, gorselMi } from '../ekHazirla.ts';
import { IconFile, IconFolder, IconX } from '../icons.tsx';
import { fmtBytes } from '../util.ts';
import type { Notify } from '../App.tsx';

const EN_COK = 20;

interface Yuklenen {
  id: string;
  ad: string;
  boyut: number;
  sayfa: number | null;
  uyarilar: string[];
}

interface BekleyenEk<T> {
  key: string;
  ad: string;
  boyut: number;
  /** Görselin yerel önizlemesi (nesne URL'si). */
  onizleme: string | null;
  durum: 'yukleniyor' | 'hazir' | 'hata';
  ek?: T;
  hata?: string;
  /** Tarayıcıdaki dönüştürme notu (ör. WebP → PNG). */
  not?: string | null;
  ac: AbortController;
}

let sayac = 0;

export interface EkKutusu<T> {
  /** Yüklenmiş, gönderilebilir ekler. */
  hazir: T[];
  yukleniyor: boolean;
  /** Metin kutusunun üstündeki şerit; ek yoksa null. */
  serit: ReactNode;
  ekle: (files: File[]) => void;
  /** Ekler mesajla gitti: listeyi boşaltır (sunucudaki kopyalar mesajındır). */
  gonderildi: () => void;
  /** Gönderilmeyecek ekleri sunucudan da silerek boşaltır. */
  birak: () => void;
}

export function useEkler<T extends Yuklenen>(
  yukle: (veri: Blob, ad: string, signal: AbortSignal) => Promise<T>,
  sil: (id: string) => Promise<unknown>,
  notify: Notify,
): EkKutusu<T> {
  const [ekler, setEkler] = useState<BekleyenEk<T>[]>([]);
  const ref = useRef(ekler);
  ref.current = ekler;

  function atla(e: BekleyenEk<T>) {
    e.ac.abort();
    if (e.onizleme) URL.revokeObjectURL(e.onizleme);
    if (e.ek) sil(e.ek.id).catch(() => {});
  }
  const atlaRef = useRef(atla);
  atlaRef.current = atla;
  useEffect(() => () => ref.current.forEach((e) => atlaRef.current(e)), []);

  function guncelle(key: string, d: Partial<BekleyenEk<T>>) {
    setEkler((es) => es.map((e) => (e.key === key ? { ...e, ...d } : e)));
  }

  function ekle(files: File[]) {
    const yer = EN_COK - ref.current.length;
    if (yer <= 0) {
      notify(`Bir mesaja en çok ${EN_COK} dosya eklenebilir.`, true);
      return;
    }
    if (files.length > yer) notify(`Bir mesaja en çok ${EN_COK} dosya eklenebilir; ilk ${yer} dosya eklendi.`, true);
    for (const f of files.slice(0, yer)) {
      const key = `e${++sayac}`;
      const yeni: BekleyenEk<T> = {
        key,
        ad: f.name || 'yapistirilan.png',
        boyut: f.size,
        onizleme: gorselMi(f) ? URL.createObjectURL(f) : null,
        durum: 'yukleniyor',
        ac: new AbortController(),
      };
      setEkler((es) => [...es, yeni]);
      void (async () => {
        try {
          const h = await ekHazirla(f.name ? f : new File([f], 'yapistirilan.png', { type: f.type }));
          const ek = await yukle(h.veri, h.ad, yeni.ac.signal);
          // Kullanıcı yükleme sürerken eki kaldırdıysa sunucudaki kopyayı da sil
          if (!ref.current.some((e) => e.key === key)) {
            sil(ek.id).catch(() => {});
            return;
          }
          guncelle(key, { durum: 'hazir', ek, ad: ek.ad, boyut: ek.boyut, not: h.not });
        } catch (err) {
          if (!yeni.ac.signal.aborted) guncelle(key, { durum: 'hata', hata: (err as Error).message });
        }
      })();
    }
  }

  function kaldir(key: string) {
    const e = ref.current.find((x) => x.key === key);
    if (e) atla(e);
    setEkler((es) => es.filter((x) => x.key !== key));
  }

  function gonderildi() {
    for (const e of ref.current) {
      if (e.onizleme) URL.revokeObjectURL(e.onizleme);
      if (e.durum !== 'hazir') e.ac.abort();
    }
    setEkler([]);
  }

  function birak() {
    if (!ref.current.length) return;
    ref.current.forEach(atla);
    setEkler([]);
  }

  return {
    hazir: ekler.filter((e) => e.durum === 'hazir' && e.ek).map((e) => e.ek!),
    yukleniyor: ekler.some((e) => e.durum === 'yukleniyor'),
    ekle,
    gonderildi,
    birak,
    serit: ekler.length ? (
      <div className="ek-seridi">
        {ekler.map((e) => (
          <div
            key={e.key}
            className={`ek-kutu${e.durum === 'hata' ? ' hata' : ''}`}
            title={[e.ad, e.hata, e.not, ...(e.ek?.uyarilar ?? [])].filter(Boolean).join('\n')}
          >
            {e.onizleme ? <img src={e.onizleme} alt="" /> : <IconFile />}
            <span className="ek-kutu-metin">
              <span className="ek-ad">{e.ad}</span>
              <span className="ek-bilgi">
                {e.durum === 'yukleniyor'
                  ? 'yükleniyor…'
                  : e.durum === 'hata'
                    ? e.hata
                    : [e.ek?.sayfa ? `${e.ek.sayfa} sayfa` : null, fmtBytes(e.boyut), e.not, e.ek?.uyarilar.length ? 'uyarı var' : null]
                        .filter(Boolean)
                        .join(' · ')}
              </span>
            </span>
            <button className="ek-kaldir" onClick={() => kaldir(e.key)} title="Kaldır" aria-label={`${e.ad} ekini kaldır`}>
              <IconX size={12} />
            </button>
          </div>
        ))}
      </div>
    ) : null,
  };
}

/** Ajan ekranlarının ek kutusu: dosyalar bu bilgisayardaki yerel ajana yüklenir. */
export const useAjanEkleri = (notify: Notify) => useEkler(agentApi.ekYukle, agentApi.ekSil, notify);

// ---------------------------------------------------------------- mesajdaki ekler

/**
 * Görselin nesne adresi. Yerel ajanın sayfasında her istek anahtar başlığı ister; <img src> ve <a href> başlık
 * gönderemediği için sohbet ve ajan görselleri indirilip gösterilir.
 */
export function useGorselAdresi(kimlik: string, al: () => Promise<Blob>): { url: string | null; hata: string | null } {
  const [durum, setDurum] = useState<{ url: string | null; hata: string | null }>({ url: null, hata: null });
  const alRef = useRef(al);
  alRef.current = al;
  useEffect(() => {
    let canli = true;
    let adres: string | null = null;
    setDurum({ url: null, hata: null });
    alRef
      .current()
      .then((b) => {
        if (!canli) return;
        adres = URL.createObjectURL(b);
        setDurum({ url: adres, hata: null });
      })
      .catch((err: Error) => canli && setDurum({ url: null, hata: err.message }));
    return () => {
      canli = false;
      if (adres) URL.revokeObjectURL(adres);
    };
  }, [kimlik]);
  return durum;
}

function AjanGorseli({ oturum, ek }: { oturum: string; ek: AgentEk }) {
  const { url, hata } = useGorselAdresi(`${oturum}/${ek.yol}`, () => agentApi.ekGorseli(oturum, ek.yol));
  if (hata) return <EkCipi ek={{ ...ek, uyari: 'görsel dosyası artık yerinde değil' }} />;
  return (
    <a className="ek-gorsel" href={url ?? undefined} target="_blank" rel="noreferrer" title={`${ek.yol} · ${fmtBytes(ek.boyut)}`}>
      {url && <img src={url} alt={ek.ad} />}
    </a>
  );
}

function EkCipi({ ek }: { ek: AgentEk }) {
  return (
    <span className="ek-belge" title={[ek.yol, ek.uyari].filter(Boolean).join('\n')}>
      {ek.tur === 'klasor' ? <IconFolder /> : <IconFile />}
      <span className="ek-ad">{ek.anma ? ek.yol : ek.ad}</span>
      <span className="ek-bilgi">{ek.kapsam ?? fmtBytes(ek.boyut)}</span>
      {ek.uyari && <span className="ek-uyari">!</span>}
    </span>
  );
}

/** Ajan oturumundaki kullanıcı mesajının ekleri ve @ ile andığı dosyalar. */
export function AjanEkListesi({ oturum, ekler }: { oturum: string; ekler: AgentEk[] }) {
  if (!ekler.length) return null;
  return (
    <div className="ek-listesi">
      {ekler.map((e, i) => (e.tur === 'gorsel' && !e.uyari ? <AjanGorseli key={i} oturum={oturum} ek={e} /> : <EkCipi key={i} ek={e} />))}
    </div>
  );
}
