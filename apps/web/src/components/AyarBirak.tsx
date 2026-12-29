// Ayar dosyasından model hizmeti ekleme: opencode.json sayfaya bırakılır, içinden çıkanlar gösterilir, kullanıcı onaylayınca
// kaydedilir. Dosyayı yerel ajan okur (anahtar arayüze geri gelmez); dosyanın metni yalnızca bu sayfada, eklenene kadar durur.
import { useCallback, useEffect, useRef, useState } from 'react';
import type { CliAyarDosyasi, CliListesi, CliOnizleme } from '@yonga/protocol';
import { agentApi } from '../api.ts';
import type { Notify } from '../App.tsx';
import { IconFile } from '../icons.tsx';

const EN_COK = 2 * 1024 * 1024;
const baglamYaz = (n: number) => `${Math.round(n / (n % 1024 === 0 ? 1024 : 1000))}K`;

type Kaynak = CliOnizleme['kaynaklar'][number];

function anahtarDurumu(k: Kaynak): { metin: string; sorun: boolean } {
  switch (k.anahtar) {
    case 'dosyada':
      return { metin: 'dosyadan alındı', sorun: false };
    case 'ortam':
      return { metin: `${k.apiAnahtariDegiskeni} ortam değişkeninden okunur`, sorun: false };
    case 'eksik':
      return { metin: k.apiAnahtariDegiskeni ? `${k.apiAnahtariDegiskeni} ortam değişkeni bu bilgisayarda tanımlı değil` : 'dosyanın gösterdiği yerde bulunamadı', sorun: true };
    case 'yok':
      return { metin: 'dosyada anahtar yok', sorun: false };
  }
}

export function AyarBirak({ onListe, notify }: { onListe: (l: CliListesi) => void; notify: Notify }) {
  const [surukle, setSurukle] = useState(false);
  const [yapistir, setYapistir] = useState<string | null>(null);
  const [mesgul, setMesgul] = useState(false);
  const [hata, setHata] = useState<string | null>(null);
  const [dosyalar, setDosyalar] = useState<CliAyarDosyasi[]>([]);
  const [on, setOn] = useState<CliOnizleme | null>(null);
  const [bicim, setBicim] = useState<'uyarla' | 'dosya'>('uyarla');
  const [secilen, setSecilen] = useState<Set<string>>(new Set());
  const [anahtarlar, setAnahtarlar] = useState<Record<string, string>>({});
  const sec = useRef<HTMLInputElement>(null);

  const vazgec = useCallback(() => {
    setDosyalar([]);
    setOn(null);
    setHata(null);
    setAnahtarlar({});
    setYapistir(null);
  }, []);

  const oku = useCallback(async (yeni: CliAyarDosyasi[]) => {
    setHata(null);
    setOn(null);
    setMesgul(true);
    try {
      const o = await agentApi.cliAyarOnizle(yeni);
      setDosyalar(yeni);
      setOn(o);
      setSecilen(new Set(o.kaynaklar.filter((k) => !k.engel).map((k) => k.ad)));
      setBicim(o.kaynaklar.every((k) => k.engel) && o.opencode ? 'dosya' : 'uyarla');
      setAnahtarlar({});
      setYapistir(null);
    } catch (err) {
      setHata((err as Error).message);
    } finally {
      setMesgul(false);
    }
  }, []);

  const al = useCallback(
    async (liste: FileList | File[]) => {
      const f = [...liste].slice(0, 5);
      if (!f.length) return;
      if (f.reduce((n, x) => n + x.size, 0) > EN_COK) return setHata('Dosya ayar dosyası için çok büyük (en çok 2 MB).');
      await oku(await Promise.all(f.map(async (x) => ({ ad: x.name, metin: await x.text() }))));
    },
    [oku],
  );

  // Sayfanın her yerine bırakılabilir; bırakma alanı ıskalanınca tarayıcı dosyayı açıp arayüzden çıkmasın.
  useEffect(() => {
    let derinlik = 0;
    const dosyaMi = (e: DragEvent) => e.dataTransfer?.types.includes('Files') ?? false;
    const gir = (e: DragEvent) => {
      if (!dosyaMi(e)) return;
      derinlik++;
      setSurukle(true);
    };
    const uzerinde = (e: DragEvent) => dosyaMi(e) && e.preventDefault();
    const cik = (e: DragEvent) => {
      if (dosyaMi(e) && --derinlik <= 0) {
        derinlik = 0;
        setSurukle(false);
      }
    };
    const birak = (e: DragEvent) => {
      if (!dosyaMi(e)) return;
      e.preventDefault();
      derinlik = 0;
      setSurukle(false);
      if (e.dataTransfer) void al(e.dataTransfer.files);
    };
    window.addEventListener('dragenter', gir);
    window.addEventListener('dragover', uzerinde);
    window.addEventListener('dragleave', cik);
    window.addEventListener('drop', birak);
    return () => {
      window.removeEventListener('dragenter', gir);
      window.removeEventListener('dragover', uzerinde);
      window.removeEventListener('dragleave', cik);
      window.removeEventListener('drop', birak);
    };
  }, [al]);

  async function ekle() {
    setMesgul(true);
    setHata(null);
    try {
      const l = await agentApi.cliAyarEkle({ dosyalar, bicim, secilen: [...secilen], anahtarlar });
      onListe(l);
      const adlar = l.kaynaklar.filter((k) => l.eklenen.includes(k.ad)).map((k) => k.etiket);
      notify([`${adlar.join(', ')} eklendi; model seçicide görünür.`, ...l.notlar].join(' '));
      vazgec();
    } catch (err) {
      setHata((err as Error).message);
    } finally {
      setMesgul(false);
    }
  }

  const uyarlanabilir = on?.kaynaklar.some((k) => !k.engel) ?? false;
  const opencodeYok = !!on?.opencode && !on.opencode.bulunan;

  return (
    <div className="ayar-ekle">
      <div className={`ayar-birak${surukle ? ' surukle' : ''}`}>
        <IconFile />
        <div>
          <strong>{surukle ? 'Bırakın' : 'OpenCode ayar dosyanızı buraya sürükleyin'}</strong>
          <span className="muted">
            OpenCode’a eklediğiniz <span className="mono">opencode.json</span>. Adres, anahtar ve modeller dosyadan alınır; kaydetmeden önce gösterilir.
          </span>
        </div>
        <span className="row" style={{ gap: 8 }}>
          <button className="btn sm" disabled={mesgul} onClick={() => sec.current?.click()}>
            Dosya seç
          </button>
          <button className="btn ghost sm" disabled={mesgul} onClick={() => setYapistir(yapistir === null ? '' : null)}>
            Metin yapıştır
          </button>
        </span>
        <input
          ref={sec}
          type="file"
          multiple
          hidden
          accept=".json,.jsonc,application/json"
          aria-label="Ayar dosyası"
          onChange={(e) => {
            const f = [...(e.target.files ?? [])];
            e.target.value = '';
            void al(f);
          }}
        />
      </div>

      {yapistir !== null && (
        <div className="ayar-metin">
          <textarea className="textarea mono" rows={8} autoFocus spellCheck={false} aria-label="Ayar metni" placeholder={'{\n  "provider": { … }\n}'} value={yapistir} onChange={(e) => setYapistir(e.target.value)} />
          <button className="btn sm" disabled={mesgul || !yapistir.trim()} onClick={() => void oku([{ ad: 'yapıştırılan metin', metin: yapistir }])}>
            Oku
          </button>
        </div>
      )}

      {hata && (
        <div className="notice error" role="alert">
          {hata}
        </div>
      )}

      {on && (
        <div className="panel ayar-onizleme">
          <div className="ayar-bas">
            <span>
              <strong>{dosyalar.map((d) => d.ad).join(', ')}</strong>
              <span className="faint"> · {on.kaynaklar.length} {on.tur === 'opencode' ? 'hizmet' : 'kayıt'} bulundu</span>
            </span>
          </div>

          {on.opencode && (
            <div className="ayar-bicim" role="radiogroup" aria-label="Dosya nasıl kullanılsın">
              <label className={`${bicim === 'uyarla' ? 'on' : ''}${uyarlanabilir ? '' : ' kapali'}`}>
                <input type="radio" name="bicim" checked={bicim === 'uyarla'} disabled={!uyarlanabilir} onChange={() => setBicim('uyarla')} />
                <span>
                  <strong>Yonga’ya uyarla</strong> <span className="faint">önerilen</span>
                  <span className="muted">Yonga hizmete kendisi bağlanır. OpenCode’un kurulu ya da açık olması gerekmez.</span>
                </span>
              </label>
              <label className={bicim === 'dosya' ? 'on' : ''}>
                <input type="radio" name="bicim" checked={bicim === 'dosya'} onChange={() => setBicim('dosya')} />
                <span>
                  <strong>Olduğu gibi kullan</strong>
                  <span className="muted">İstekler bu bilgisayardaki OpenCode ile gider; dosyanın kopyası Yonga’nın ayar klasöründe durur.</span>
                  {opencodeYok && <span className="warn-text">OpenCode bu bilgisayarda bulunamadı.</span>}
                </span>
              </label>
            </div>
          )}

          {on.kaynaklar.map((k) => {
            const a = anahtarDurumu(k);
            const uyarla = bicim === 'uyarla';
            return (
              <div key={k.ad} className={`ayar-kaynak${uyarla && !secilen.has(k.ad) ? ' secilmedi' : ''}`}>
                <label className="ayar-ad">
                  {uyarla && (
                    <input
                      type="checkbox"
                      checked={secilen.has(k.ad)}
                      disabled={!!k.engel}
                      onChange={(e) => {
                        const y = new Set(secilen);
                        if (e.target.checked) y.add(k.ad);
                        else y.delete(k.ad);
                        setSecilen(y);
                      }}
                    />
                  )}
                  <strong>{k.etiket}</strong>
                  {k.yerine && uyarla && <span className="badge plain">var olan kayıt güncellenir</span>}
                </label>
                <dl>
                  <dt>Adres</dt>
                  <dd className="mono">{k.hedef || '—'}</dd>
                  <dt>Modeller</dt>
                  <dd>
                    {k.modeller.length === 0
                      ? 'dosyada yok; eklerken hizmetin listesinden alınır'
                      : k.modeller.slice(0, 8).map((m) => (
                          <span key={m.ad} className="badge plain" title={m.ad}>
                            {m.etiket}
                            {m.baglam ? <span className="faint">&nbsp;{baglamYaz(m.baglam)}</span> : null}
                          </span>
                        ))}
                    {k.modeller.length > 8 && <span className="faint">+{k.modeller.length - 8}</span>}
                  </dd>
                  <dt>API anahtarı</dt>
                  <dd>
                    {uyarla ? <span className={a.sorun ? 'warn-text' : undefined}>{a.metin}</span> : <span className="muted">OpenCode’un kendi ayarından okunur</span>}
                    {uyarla && !k.engel && (k.anahtar === 'eksik' || k.anahtar === 'yok') && (
                      <input
                        className="input mono"
                        type="password"
                        autoComplete="off"
                        aria-label={`${k.etiket} API anahtarı`}
                        placeholder={k.anahtar === 'eksik' ? 'anahtarı buraya yazın' : 'hizmet anahtar istiyorsa buraya yazın'}
                        value={anahtarlar[k.ad] ?? ''}
                        onChange={(e) => setAnahtarlar({ ...anahtarlar, [k.ad]: e.target.value })}
                      />
                    )}
                  </dd>
                  {k.baslikAdlari.length > 0 && (
                    <>
                      <dt>Başlıklar</dt>
                      <dd className="mono">{k.baslikAdlari.join(', ')}</dd>
                    </>
                  )}
                </dl>
                {uyarla && k.engel && <p className="warn-text">Doğrudan bağlanılamaz: {k.engel}{on.opencode ? ' "Olduğu gibi kullan" seçilebilir.' : ''}</p>}
                {uyarla && k.uyarilar.map((u) => <p key={u} className="warn-text">{u}</p>)}
              </div>
            );
          })}

          {(bicim === 'uyarla' ? on.uyarilar : (on.opencode?.uyarilar ?? [])).map((u) => (
            <p key={u} className="ayar-not muted">{u}</p>
          ))}
          <p className="ayar-not muted">Bu modellerle yazışırken sorularınız ve ajanın okuduğu dosya içerikleri yukarıdaki adrese gönderilir.</p>
          <div className="row ayar-alt">
            <button className="btn primary sm" disabled={mesgul || (bicim === 'uyarla' && !secilen.size)} onClick={() => void ekle()}>
              {mesgul ? 'Ekleniyor…' : 'Ekle'}
            </button>
            <button className="btn ghost sm" disabled={mesgul} onClick={vazgec}>
              Vazgeç
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
