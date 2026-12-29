import { useCallback, useEffect, useState } from 'react';
import type { AgentInfo, CliBilgisi, CliDenemesi, CliDurumu, CliListesi } from '@yonga/protocol';
import { agentApi } from '../api.ts';
import type { Notify } from '../App.tsx';
import { AyarBirak } from './AyarBirak.tsx';

/** Kısa kullanım notu: gönderilen verinin nereye gittiği kullanıcı açmadan önce görünsün. */
const ACIKLAMA: Record<CliBilgisi['tur'], string> = {
  hizmet: 'Yonga bu adrese doğrudan bağlanır; başka bir programın açık olması gerekmez. Sorular ve ajanın okuduğu dosya içerikleri bu adrese gider.',
  claude: 'Anthropic Claude Code. API anahtarı ya da CLI’da açılmış oturum kullanılır; istemler CLI’ın bağlandığı hizmete gider.',
  codex: 'OpenAI Codex CLI. API anahtarı ya da CLI’da açılmış oturum kullanılır; istemler CLI’ın bağlandığı hizmete gider.',
  gemini: 'Google Gemini CLI. API anahtarı ya da CLI’da açılmış oturum kullanılır; istemler CLI’ın bağlandığı hizmete gider.',
  qwen: 'Qwen Code. OpenAI uyumlu bir uca bağlanır; adres cli.json içindeki ortam değişkenleriyle verilir (OPENAI_BASE_URL).',
  opencode: 'OpenCode. Sağlayıcı ve anahtar OpenCode’un kendi ayarlarından gelir.',
  ollama: 'Bu bilgisayarda çalışan Ollama modelleri. İnternet gerektirmez.',
  genel: 'İstemi standart girdiden okuyup yanıtı yazan herhangi bir komut.',
};

const satirlar = (s: string) => s.split(/[\n,]/).map((x) => x.trim()).filter(Boolean);
const argumanlar = (s: string) => s.split('\n').map((x) => x.trim()).filter(Boolean);

function KaynakSatiri({ k, durum, onListe, notify }: { k: CliBilgisi; durum: CliDurumu | undefined; onListe: (l: CliListesi) => void; notify: Notify }) {
  const hizmet = k.tur === 'hizmet';
  const [acik, setAcik] = useState(false);
  const [adres, setAdres] = useState(k.adres);
  const [mesgul, setMesgul] = useState(false);
  const [deneme, setDeneme] = useState<CliDenemesi | null>(null);
  const [komut, setKomut] = useState(k.komut);
  const [modeller, setModeller] = useState(k.modeller.join('\n'));
  const [anahtar, setAnahtar] = useState('');
  const [degisken, setDegisken] = useState(k.apiAnahtariDegiskeni);
  const [arg, setArg] = useState(k.argumanlar.join('\n'));
  const [ek, setEk] = useState(k.ekArgumanlar.join('\n'));
  const [sure, setSure] = useState(String(k.zamanAsimiSn));
  const [baglam, setBaglam] = useState(String(k.baglam));

  async function calistir<T>(f: () => Promise<T>): Promise<T | null> {
    setMesgul(true);
    try {
      return await f();
    } catch (err) {
      notify((err as Error).message, true);
      return null;
    } finally {
      setMesgul(false);
    }
  }

  async function ac() {
    let ek2: Record<string, unknown> = {};
    // Ollama'da model adı şart: ilk açılışta kurulu modeller kendiliğinden eklenir.
    if (!k.etkin && k.tur === 'ollama' && !k.modeller.length) {
      const m = await calistir(() => agentApi.cliYerelModeller(k.ad));
      if (!m) return;
      if (!m.length) return notify('Ollama’da kurulu model yok (ollama list).', true);
      setModeller(m.join('\n'));
      ek2 = { modeller: m };
    }
    const l = await calistir(() => agentApi.cliKaydet(k.ad, { etkin: !k.etkin, ...ek2 }));
    if (l) {
      onListe(l);
      notify(k.etkin ? `${k.etiket} kapatıldı.` : `${k.etiket} açıldı; model seçicide görünür.`);
    }
  }

  async function kaydet() {
    const l = await calistir(() =>
      agentApi.cliKaydet(k.ad, {
        ...(hizmet ? { adres: adres.trim() } : { komut: komut.trim() }),
        modeller: satirlar(modeller),
        apiAnahtariDegiskeni: degisken.trim(),
        argumanlar: argumanlar(arg),
        ekArgumanlar: argumanlar(ek),
        zamanAsimiSn: Number(sure),
        baglam: Number(baglam),
        ...(anahtar ? { apiAnahtari: anahtar } : {}),
      }),
    );
    if (l) {
      setAnahtar('');
      onListe(l);
      notify('Kaydedildi.');
    }
  }

  async function modelleriAl() {
    const m = await calistir(() => agentApi.cliYerelModeller(k.ad));
    if (!m) return;
    if (!m.length) return notify('Hizmet model bildirmedi; adını elle yazın.', true);
    setModeller(m.join('\n'));
    notify(`${m.length} model alındı. Kullanmayacaklarınızı silip kaydedin.`);
  }

  async function dene() {
    setDeneme(null);
    const r = await calistir(() => agentApi.cliDene(k.ad, k.modeller[0] ?? null));
    if (r) setDeneme(r);
  }

  return (
    <div className="cli-satir">
      <div className="cli-bas">
        <button
          className={`toggle${k.etkin ? ' on' : ''}`}
          role="switch"
          aria-checked={k.etkin}
          aria-label={`${k.etiket} kaynağını ${k.etkin ? 'kapat' : 'aç'}`}
          disabled={mesgul || (!k.etkin && !(hizmet ? k.adres : k.bulunan))}
          onClick={() => void ac()}
        />
        <button className="cli-ad" onClick={() => setAcik(!acik)} aria-expanded={acik}>
          <span>{k.etiket}</span>
          <span className="mono faint">{hizmet ? k.adres || 'adres girilmemiş' : (k.bulunan ?? (k.komut ? `"${k.komut}" bulunamadı` : 'komut girilmemiş'))}</span>
        </button>
        {k.etkin && durum && (durum.durum === 'hazir' ? <span className="ok-text" title={durum.metin}>hazır</span> : <span className="warn-text">{DURUM_ADI[durum.durum]}</span>)}
        {k.anahtarVar && <span className="badge">anahtar kayıtlı</span>}
        {k.etkin && (
          <button className="btn sm" disabled={mesgul} onClick={() => void dene()} title="Kısa bir istemle dener; ücretli hizmetlerde birkaç token harcar">
            {mesgul ? 'Bekleyin…' : 'Dene'}
          </button>
        )}
        <button className="btn ghost sm" onClick={() => setAcik(!acik)}>
          {acik ? 'Kapat' : 'Ayarlar'}
        </button>
      </div>
      {k.etkin && durum && durum.durum !== 'hazir' && (
        <div className="notice cli-uyari">
          <span className="grow">{durum.metin}</span>
        </div>
      )}
      {deneme && (
        <div className={`notice${deneme.ok ? ' bilgi' : ' error'}`} style={{ margin: '0 0 12px' }}>
          <span>
            {deneme.ok ? 'Yanıt geldi' : 'Çalışmadı'} ({(deneme.sureMs / 1000).toFixed(1)} sn): <span className="mono">{deneme.metin || '(boş)'}</span>
            {deneme.uyari && <> {deneme.uyari}</>}
          </span>
        </div>
      )}
      {acik && (
        <div className="cli-ayar">
          <p className="muted">{ACIKLAMA[k.tur]}</p>
          <div className="cli-alanlar">
            {hizmet ? (
              <label className="field">
                <span className="label">Hizmet adresi</span>
                <input className="input mono" value={adres} onChange={(e) => setAdres(e.target.value)} placeholder="https://adres/v1" />
              </label>
            ) : (
              <label className="field">
                <span className="label">Komut ya da tam yol</span>
                <input className="input mono" value={komut} onChange={(e) => setKomut(e.target.value)} />
              </label>
            )}
            <label className="field">
              <span className="label">API anahtarı {k.anahtarVar ? '(kayıtlı; değiştirmek için yazın)' : '(isteğe bağlı)'}</span>
              <span className="row" style={{ gap: 6 }}>
                <input className="input mono grow" type="password" autoComplete="off" value={anahtar} placeholder={k.anahtarVar ? '••••••••' : ''} onChange={(e) => setAnahtar(e.target.value)} />
                {k.anahtarVar && (
                  <button className="btn sm" type="button" disabled={mesgul} onClick={() => void calistir(() => agentApi.cliKaydet(k.ad, { apiAnahtari: '' })).then((l) => l && onListe(l))}>
                    Sil
                  </button>
                )}
              </span>
            </label>
            <label className="field">
              <span className="label">Anahtarın ortam değişkeni</span>
              <input className="input mono" value={degisken} onChange={(e) => setDegisken(e.target.value)} placeholder="ör. ANTHROPIC_API_KEY" />
            </label>
            <label className="field">
              <span className="label">
                Modeller (satır başına bir{hizmet ? '' : '; boşsa CLI’ın varsayılanı'})
                {hizmet && (
                  <button className="linkbtn" type="button" disabled={mesgul} onClick={() => void modelleriAl()}>
                    hizmetten al
                  </button>
                )}
              </span>
              <textarea className="textarea mono" rows={3} value={modeller} onChange={(e) => setModeller(e.target.value)} />
            </label>
            {k.tur === 'genel' && (
              <label className="field">
                <span className="label">Argümanlar (satır başına bir; {'{model}'} seçilen model)</span>
                <textarea className="textarea mono" rows={3} value={arg} onChange={(e) => setArg(e.target.value)} />
              </label>
            )}
            {!hizmet && (
              <label className="field">
                <span className="label">Ek argümanlar (satır başına bir)</span>
                <textarea className="textarea mono" rows={3} value={ek} onChange={(e) => setEk(e.target.value)} />
              </label>
            )}
            <label className="field">
              <span className="label">Sessizlik sınırı (sn)</span>
              <input className="input mono" type="number" min={0} value={sure} onChange={(e) => setSure(e.target.value)} />
            </label>
            <label className="field">
              <span className="label">Bağlam penceresi (token)</span>
              <input className="input mono" type="number" min={2048} value={baglam} onChange={(e) => setBaglam(e.target.value)} />
            </label>
          </div>
          {k.ayarDosyasi && <p className="faint">OpenCode sizin verdiğiniz ayar dosyasıyla çalıştırılır. Dosyayı değiştirmek için yenisini yukarıya bırakın.</p>}
          {k.baslikAdlari.length > 0 && <p className="faint">Gönderilen ek başlıklar: <span className="mono">{k.baslikAdlari.join(', ')}</span></p>}
          {k.ortamAdlari.length > 0 && <p className="faint">cli.json’daki ek ortam değişkenleri: <span className="mono">{k.ortamAdlari.join(', ')}</span></p>}
          <div className="row" style={{ gap: 8 }}>
            <button className="btn primary sm" disabled={mesgul} onClick={() => void kaydet()}>
              Kaydet
            </button>
            {!k.hazir && (
              <button className="btn sm" disabled={mesgul} onClick={() => window.confirm(`${k.etiket} silinsin mi?`) && void calistir(() => agentApi.cliSil(k.ad)).then((l) => l && onListe(l))}>
                Sil
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

const DURUM_ADI: Record<CliDurumu['durum'], string> = { hazir: 'hazır', kapali: 'açık değil', yok: 'kurulu değil', anahtar: 'anahtar sorunu', erisim: 'ulaşılamıyor' };

/** Bu bilgisayarın ayarları: yerel ajanın açılışı ve harici CLI model kaynakları. Yalnızca yerel arayüzde vardır. */
export function BilgisayarView({ info, notify }: { info: AgentInfo | null; notify: Notify }) {
  const [liste, setListe] = useState<CliListesi | null>(null);
  const [baslangic, setBaslangic] = useState<{ kurulu: boolean; acilista: boolean } | null>(null);
  const [yeniAd, setYeniAd] = useState('');

  const yukle = useCallback(() => {
    agentApi.cliListesi().then(setListe).catch((err: Error) => notify(err.message, true));
    agentApi.baslangic().then(setBaslangic).catch(() => {});
  }, [notify]);
  useEffect(yukle, [yukle]);

  // Kaynak eklenince ya da değişince hemen, sonra sayfa açık durdukça yeniden bakılır.
  const [durumlar, setDurumlar] = useState<CliDurumu[]>([]);
  const acikKaynaklar = liste?.kaynaklar.filter((k) => k.etkin) ?? [];
  const imza = JSON.stringify(acikKaynaklar);
  useEffect(() => {
    if (imza === '[]') return setDurumlar([]);
    let live = true;
    const bak = () => document.hidden || void agentApi.cliDurumlari().then((d) => live && setDurumlar(d)).catch(() => {});
    bak();
    const t = setInterval(bak, 15_000);
    return () => {
      live = false;
      clearInterval(t);
    };
  }, [imza]);
  const satir = (k: CliBilgisi) => <KaynakSatiri key={`${k.ad}:${k.komut}:${k.adres}:${k.modeller.join()}`} k={k} durum={durumlar.find((d) => d.ad === k.ad)} onListe={setListe} notify={notify} />;
  const eklenen = liste?.kaynaklar.filter((k) => k.etkin || !k.hazir) ?? [];
  const oteki = liste?.kaynaklar.filter((k) => !k.etkin && k.hazir) ?? [];

  async function acilis() {
    if (!baslangic) return;
    try {
      setBaslangic(await agentApi.baslangicAyarla(!baslangic.acilista));
    } catch (err) {
      notify((err as Error).message, true);
    }
  }

  async function ekle() {
    try {
      setListe(await agentApi.cliKaydet(yeniAd.trim(), { tur: 'genel' }));
      setYeniAd('');
    } catch (err) {
      notify((err as Error).message, true);
    }
  }

  return (
    <>
      <div className="topbar">
        <span className="topbar-title">Bu bilgisayar</span>
      </div>
      <div className="page">
        <div className="page-col">
          <section className="section">
            <div className="section-head">
              <div>
                <h2>Yerel ajan</h2>
                <p>Klasörlerinizde çalışan süreç. Arayüzü de bu süreç sunar; terminal açık tutmanız gerekmez.</p>
              </div>
            </div>
            <div className="panel kv">
              <div className="k">Sürüm</div>
              <div className="mono">{info?.version ?? '—'}</div>
              <div className="k">Ayar klasörü</div>
              <div className="mono" style={{ overflowWrap: 'anywhere' }}>{info?.home ?? '—'}</div>
              <div className="k">Sunucu (Gateway)</div>
              <div className="mono">
                {info?.gateway ?? '—'} {info && (info.gatewayOk ? <span className="ok-text">bağlı</span> : <span className="err-text">{info.gatewayError ?? 'ulaşılamıyor'}</span>)}
              </div>
              <div className="k">Windows ile başlat</div>
              <div className="row" style={{ gap: 10 }}>
                {baslangic?.kurulu ? (
                  <>
                    <button className={`toggle${baslangic.acilista ? ' on' : ''}`} role="switch" aria-checked={baslangic.acilista} aria-label="Windows oturumuyla başlat" onClick={() => void acilis()} />
                    <span className="faint">{baslangic.acilista ? 'oturum açılınca arka planda başlar' : 'kapalı'}</span>
                  </>
                ) : (
                  <span className="faint">yalnızca kurulu kopyada ayarlanır</span>
                )}
              </div>
            </div>
          </section>

          <section className="section">
            <div className="section-head">
              <div>
                <h2>Kendi yapay zekâ hizmetiniz</h2>
                <p>
                  OpenCode’da kullandığınız hizmeti sohbette ve ajanda model olarak kullanın. İstek sunucuya (Gateway) uğramaz, bu bilgisayardan gider. Hizmet çalışmazsa yalnızca o yanıt hata verir,
                  sunucu modelleri etkilenmez.
                </p>
              </div>
            </div>
            {liste?.hata && (
              <div className="notice error" style={{ margin: '0 0 12px' }}>
                cli.json: {liste.hata}
              </div>
            )}
            <AyarBirak onListe={setListe} notify={notify} />
            {eklenen.length > 0 && <div className="panel cli-listesi">{eklenen.map(satir)}</div>}
            <details className="cli-oteki">
              <summary>Komut satırı aracını elle ekle</summary>
              <p className="muted">Bu bilgisayarda kurulu bir araç da model olarak kullanılabilir; Yonga aracı her istekte kendisi çalıştırır.</p>
              <div className="panel cli-listesi">{oteki.map(satir)}</div>
              <form
                className="form-row"
                style={{ marginTop: 12 }}
                onSubmit={(e) => {
                  e.preventDefault();
                  void ekle();
                }}
              >
                <label className="field">
                  <span className="label">Başka bir komut ekle</span>
                  <input className="input mono" value={yeniAd} onChange={(e) => setYeniAd(e.target.value)} placeholder="kısa ad, ör. llm" />
                </label>
                <button className="btn" disabled={!/^[a-z0-9][a-z0-9-]*$/.test(yeniAd.trim())}>
                  Ekle
                </button>
              </form>
            </details>
            {liste && (
              <p className="faint" style={{ marginTop: 12, fontSize: 12.5 }}>
                Ayarlar ve API anahtarları: <span className="mono">{liste.dosya}</span>. Dosya yalnızca bu bilgisayarda kalır; anahtar arayüze geri gönderilmez.
              </p>
            )}
          </section>
        </div>
      </div>
    </>
  );
}
