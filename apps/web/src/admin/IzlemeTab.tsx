// Yönetim → İzleme: sunucunun CPU, GPU ve bellek kadranları; isteğe bağlı güç sınırı.
import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { CanliOlcum, GpuOlcumu, GucSiniri } from '@yonga/protocol';
import { api } from '../api.ts';
import { fmtBytes, fmtDuration } from '../util.ts';
import type { Notify } from '../App.tsx';

const ARALIK_MS = 2000;
const GECMIS = 60; // 2 dakika

const mib = (n: number) => fmtBytes(n * 1048576);
const gib = (n: number) => (n / 1024).toLocaleString('tr-TR', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const bellek = (dolu: number, toplam: number) => `${gib(dolu)} / ${gib(toplam)} GB`;
const sayi = (n: number) => n.toLocaleString('tr-TR', { maximumFractionDigits: n < 10 ? 1 : 0 });

/** İşlemcinin üst sınırı bildirilmez: ölçek, görülen en yüksek değerin sığdığı ilk basamaktır. */
const CPU_WATT = [45, 65, 95, 125, 170, 230, 300, 400, 600];
const cpuOlcegi = (enCok: number) => CPU_WATT.find((x) => x >= enCok) ?? 1000;

export function IzlemeTab({ notify }: { notify: Notify }) {
  const [gecmis, setGecmis] = useState<CanliOlcum[]>([]);
  const [hata, setHata] = useState<string | null>(null);
  const cpuEnCok = useRef(0);

  const ekle = (o: CanliOlcum) => {
    cpuEnCok.current = Math.max(cpuEnCok.current, o.cpu.gucW ?? 0);
    setGecmis((g) => [...g, o].slice(-GECMIS));
  };

  useEffect(() => {
    let acik = true;
    let t: ReturnType<typeof setTimeout>;
    const tur = async () => {
      if (!document.hidden) {
        try {
          const o = await api.admin.sunucuOlcum();
          if (!acik) return;
          ekle(o);
          setHata(null);
        } catch (err) {
          if (!acik) return;
          setHata((err as Error).message);
        }
      }
      t = setTimeout(() => void tur(), ARALIK_MS);
    };
    void tur();
    return () => {
      acik = false;
      clearTimeout(t);
    };
  }, []);

  async function guc(istek: { hedef: 'cpu' } | { hedef: 'gpu'; uuid: string }, deger: number | null) {
    try {
      ekle(await api.admin.sunucuGuc({ ...istek, deger }));
      notify(deger === null ? 'Güç sınırı kaldırıldı, önceki ayara dönüldü.' : 'Güç sınırı uygulandı.');
    } catch (err) {
      notify((err as Error).message, true);
    }
  }

  const o = gecmis[gecmis.length - 1];
  if (!o) return <div className="faint">{hata ?? 'Ölçülüyor…'}</div>;
  const seri = (al: (x: CanliOlcum) => number | null) => gecmis.map((x) => ({ zaman: x.zaman, v: al(x) }));
  const ram = o.ramToplamMiB - o.ramBosMiB;

  return (
    <>
      {hata && <div className="err-text" style={{ marginBottom: 12 }}>Ölçüm alınamıyor: {hata}</div>}
      <Aygit
        tur="İşlemci"
        ad={o.cpu.ad}
        bilgi={`${o.cpu.izlek} iş parçacığı`}
        guc={
          <GucAyari
            s={o.guc.cpu}
            aciklama="Windows'un en yüksek işlemci durumunu sınırlar (watt sınırı sürücüsüz verilemez; sonucu güç kadranından izleyin). %100'ün altında turbo kapanır, CPU'da çalışan modeller yavaşlar."
            uygula={(d) => guc({ hedef: 'cpu' }, d)}
          />
        }
      >
        <Kadran ad="Kullanım" birim="%" v={o.cpu.kullanimYuzde} enCok={100} seri={seri((x) => x.cpu.kullanimYuzde)} />
        <Kadran ad="Sıcaklık" birim="°C" v={o.cpu.sicaklikC} enCok={110} uyari={85} kritik={95} not={o.cpu.sicaklikNotu} seri={seri((x) => x.cpu.sicaklikC)} />
        <Kadran ad="Güç" birim="W" v={o.cpu.gucW} enCok={cpuOlcegi(cpuEnCok.current)} not={o.cpu.gucNotu} seri={seri((x) => x.cpu.gucW)} />
        <Kadran
          ad="RAM"
          birim="%"
          v={Math.round((ram / o.ramToplamMiB) * 100)}
          enCok={100}
          uyari={90}
          kritik={97}
          alt={bellek(ram, o.ramToplamMiB)}
          seri={seri((x) => Math.round(((x.ramToplamMiB - x.ramBosMiB) / x.ramToplamMiB) * 100))}
        />
      </Aygit>

      {o.gpuHata && (
        <section className="section">
          <div className="panel panel-pad faint">{o.gpuHata}</div>
        </section>
      )}
      {o.gpular.map((g, i) => (
        <GpuAygiti key={g.uuid || i} g={g} no={o.gpular.length > 1 ? i : null} siniri={o.guc.gpu[g.uuid]} gecmis={gecmis} uygula={(d) => guc({ hedef: 'gpu', uuid: g.uuid }, d)} />
      ))}

      <section className="section">
        <div className="panel kv">
          <div className="k">Disk (veri)</div>
          <div className="mono">{o.disk ? `${mib(o.disk.bosMiB)} boş / ${mib(o.disk.toplamMiB)} · ${o.disk.yol}` : 'okunamadı'}</div>
          <div className="k">Çalışma süresi</div>
          <div className="mono">
            sistem {fmtDuration(o.sistemCalismaSn)} · Gateway {fmtDuration(o.gatewayCalismaSn)}
          </div>
        </div>
      </section>
    </>
  );
}

function GpuAygiti({
  g,
  no,
  siniri,
  gecmis,
  uygula,
}: {
  g: GpuOlcumu;
  no: number | null;
  siniri: GucSiniri | undefined;
  gecmis: CanliOlcum[];
  uygula: (deger: number | null) => Promise<void>;
}) {
  const seri = (al: (x: GpuOlcumu) => number | null) =>
    gecmis.map((o) => {
      const x = o.gpular.find((y) => y.uuid === g.uuid);
      return { zaman: o.zaman, v: x ? al(x) : null };
    });
  const vram = (x: GpuOlcumu) => (x.bellekToplamMiB ? Math.round(((x.bellekKullanilanMiB ?? 0) / x.bellekToplamMiB) * 100) : null);
  const gucEnCok = g.gucSiniriW !== null ? (g.gucEnCokW ?? g.gucSiniriW) : (g.gucUygulananW ?? g.gucEnCokW ?? 100);
  const bilgi = [g.saatMHz !== null ? `${sayi(g.saatMHz)} MHz` : null, g.fanYuzde !== null ? `fan %${g.fanYuzde}` : null].filter(Boolean).join(' · ');
  return (
    <Aygit
      tur={no === null ? 'Ekran kartı' : `Ekran kartı ${no}`}
      ad={g.ad}
      bilgi={bilgi}
      guc={
        siniri && (
          <GucAyari
            s={siniri}
            aciklama="Ekran kartının çekebileceği en yüksek güç. Düşürünce kart daha serin ve sessiz çalışır, yanıtlar yavaşlar."
            uygula={uygula}
          />
        )
      }
    >
      <Kadran ad="Kullanım" birim="%" v={g.kullanimYuzde} enCok={100} seri={seri((x) => x.kullanimYuzde)} />
      <Kadran ad="Sıcaklık" birim="°C" v={g.sicaklikC} enCok={110} uyari={80} kritik={88} seri={seri((x) => x.sicaklikC)} />
      <Kadran ad="Güç" birim="W" v={g.gucW} enCok={Math.round(gucEnCok)} sinir={siniri?.aktif ? siniri.deger : null} seri={seri((x) => x.gucW)} />
      <Kadran
        ad="VRAM"
        birim="%"
        v={vram(g)}
        enCok={100}
        alt={g.bellekToplamMiB ? bellek(g.bellekKullanilanMiB ?? 0, g.bellekToplamMiB) : undefined}
        seri={seri(vram)}
      />
    </Aygit>
  );
}

function Aygit({ tur, ad, bilgi, guc, children }: { tur: string; ad: string; bilgi: string; guc: ReactNode; children: ReactNode }) {
  return (
    <section className="section">
      <div className="panel aygit">
        <header className="aygit-bas">
          <span className="label">{tur}</span>
          <strong>{ad}</strong>
          <span className="grow" />
          <span className="mono faint">{bilgi}</span>
        </header>
        <div className="kadranlar">{children}</div>
        {guc}
      </div>
    </section>
  );
}

// ---------------------------------------------------------------- kadran

const M = 60;
const R = 46;
const BASLA = 135;
const TARA = 270;

function nokta(derece: number, r: number): [number, number] {
  const a = (derece * Math.PI) / 180;
  return [M + r * Math.cos(a), M + r * Math.sin(a)];
}
function yay(oran: number): string {
  const son = BASLA + TARA * oran;
  const [x1, y1] = nokta(BASLA, R);
  const [x2, y2] = nokta(son, R);
  return `M${x1} ${y1}A${R} ${R} 0 ${TARA * oran > 180 ? 1 : 0} 1 ${x2} ${y2}`;
}

interface Ornek {
  zaman: string;
  v: number | null;
}

function Kadran({
  ad,
  birim,
  v,
  enCok,
  uyari,
  kritik,
  sinir,
  alt,
  not,
  seri,
}: {
  ad: string;
  birim: '%' | '°C' | 'W';
  v: number | null;
  enCok: number;
  uyari?: number;
  kritik?: number;
  /** Etkin güç sınırı: kadranda çentik. */
  sinir?: number | null;
  alt?: string;
  not?: string | null;
  seri: Ornek[];
}) {
  const oran = v === null ? 0 : Math.min(1, Math.max(0, v / enCok));
  const durum = v !== null && kritik !== undefined && v >= kritik ? 'kritik' : v !== null && uyari !== undefined && v >= uyari ? 'uyari' : '';
  const metin = v === null ? '—' : sayi(v);
  return (
    <div className={`kadran ${durum}`}>
      <svg viewBox="0 0 120 108" role="img" aria-label={`${ad}: ${v === null ? (not ?? 'ölçülemiyor') : `${metin} ${birim}, en çok ${enCok}`}`}>
        {Array.from({ length: 11 }, (_, i) => {
          const d = BASLA + (TARA * i) / 10;
          const [x1, y1] = nokta(d, 54);
          const [x2, y2] = nokta(d, i % 5 === 0 ? 58.5 : 56.5);
          return <line key={i} className="kadran-cizgi" x1={x1} y1={y1} x2={x2} y2={y2} />;
        })}
        <path className="kadran-zemin" d={yay(1)} />
        {uyari !== undefined && <Isaret oran={uyari / enCok} sinif="kadran-esik" />}
        {/* Tam yay, kesikli çizgiyle doldurulur: değer değişince geçiş akıcı olur. */}
        <path className="kadran-deger" d={yay(1)} pathLength={1} strokeDasharray={`${oran} 2`} style={oran === 0 ? { opacity: 0 } : undefined} />
        {sinir !== null && sinir !== undefined && <Isaret oran={sinir / enCok} sinif="kadran-sinir" />}
        <text className="kadran-sayi" x={M} y={M + 6}>
          {metin}
        </text>
        <text className="kadran-birim" x={M} y={M + 20}>
          {v === null ? '' : birim}
        </text>
        <text className="kadran-uc" x={24} y={106} textAnchor="middle">
          0
        </text>
        <text className="kadran-uc" x={96} y={106} textAnchor="middle">
          {enCok}
        </text>
      </svg>
      <div className="kadran-ad">
        {ad}
        {durum && <span className="kadran-durum">{durum === 'kritik' ? 'çok yüksek' : 'yüksek'}</span>}
      </div>
      <div className="kadran-dip">
        <Cizgi seri={seri} enCok={enCok} birim={birim} bos={v === null ? (not ?? 'ölçülemiyor') : null} alt={alt ?? (sinir ? `sınır ${sinir} W` : undefined)} />
      </div>
    </div>
  );
}

function Isaret({ oran, sinif }: { oran: number; sinif: string }) {
  const d = BASLA + TARA * Math.min(1, oran);
  const [x1, y1] = nokta(d, R - 5);
  const [x2, y2] = nokta(d, R + 5);
  return <line className={sinif} x1={x1} y1={y1} x2={x2} y2={y2} />;
}

/** Son iki dakikanın çizgisi; üzerine gelince o andaki değer yazılır. */
function Cizgi({ seri, enCok, birim, bos, alt }: { seri: Ornek[]; enCok: number; birim: string; bos: string | null; alt?: string }) {
  const [uzeri, setUzeri] = useState<number | null>(null);
  if (bos) return <div className="kadran-alt">{bos}</div>;
  const x = (i: number) => ((GECMIS - seri.length + i) / (GECMIS - 1)) * 100;
  const y = (v: number) => 23 - Math.min(1, v / enCok) * 22;
  let d = '';
  let kalem = false;
  seri.forEach((s, i) => {
    if (s.v === null) {
      kalem = false;
      return;
    }
    d += `${kalem ? 'L' : 'M'}${x(i).toFixed(2)} ${y(s.v).toFixed(2)}`;
    kalem = true;
  });
  const secili = uzeri === null ? null : seri[uzeri];
  const sn = secili ? Math.round((Date.now() - Date.parse(secili.zaman)) / 1000) : 0;
  return (
    <>
      <svg
        className="kadran-gecmis"
        viewBox="0 0 100 24"
        preserveAspectRatio="none"
        aria-hidden="true"
        onMouseMove={(e) => {
          const k = e.currentTarget.getBoundingClientRect();
          const i = Math.round(((e.clientX - k.left) / k.width) * (GECMIS - 1)) - (GECMIS - seri.length);
          setUzeri(i >= 0 && i < seri.length ? i : null);
        }}
        onMouseLeave={() => setUzeri(null)}
      >
        <path d={d} />
        {uzeri !== null && <line x1={x(uzeri)} x2={x(uzeri)} y1={0} y2={24} />}
      </svg>
      <div className="kadran-alt">
        {secili ? `${secili.v === null ? '—' : `${sayi(secili.v)} ${birim}`} · ${sn} sn önce` : (alt ?? 'son 2 dakika')}
      </div>
    </>
  );
}

// ---------------------------------------------------------------- güç sınırı

/**
 * Kapalı gelir: kaydırıcı o anki değerde soluk durur, hiçbir ayar değiştirilmez. Kaydırıcı çekilip bırakılınca sınır
 * uygulanır ve etkin olur; "Sınırı kaldır" önceki değere döndürür.
 */
function GucAyari({ s, aciklama, uygula }: { s: GucSiniri; aciklama: string; uygula: (deger: number | null) => Promise<void> }) {
  const [taslak, setTaslak] = useState<number | null>(null);
  const [mesgul, setMesgul] = useState(false);
  const tusBekle = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const sonBirak = useRef<() => void>(() => {});
  const deger = taslak ?? s.deger ?? Math.round(s.simdiki ?? s.varsayilan);
  const birimli = (n: number) => (s.birim === '%' ? `%${n}` : `${n} W`);

  async function gonder(d: number | null) {
    setMesgul(true);
    await uygula(d);
    setTaslak(null);
    setMesgul(false);
  }
  const birak = () => {
    clearTimeout(tusBekle.current);
    if (taslak !== null && taslak !== s.deger && !mesgul) void gonder(taslak);
    else setTaslak(null);
  };
  /** Klavyede her ok tuşu ayrı bir bırakmadır: tuşlara basma bitince uygulanır. */
  const tusBirak = () => {
    clearTimeout(tusBekle.current);
    tusBekle.current = setTimeout(() => sonBirak.current(), 900);
  };
  sonBirak.current = birak;

  return (
    <div className={`guc${s.aktif ? ' aktif' : ''}`}>
      <div className="guc-bas">
        <span className="label">Güç sınırı</span>
        <span className={`badge${s.aktif ? ' accent' : ''}`}>{!s.destek ? 'desteklenmiyor' : s.aktif ? 'etkin' : 'kapalı'}</span>
        <span className="grow" />
        {s.aktif && (
          <button className="btn ghost sm" disabled={mesgul} onClick={() => void gonder(null)}>
            Sınırı kaldır
          </button>
        )}
      </div>
      {s.destek ? (
        <>
          <div className="guc-satir">
            <span className="mono faint">{birimli(s.enAz)}</span>
            <input
              type="range"
              aria-label="Güç sınırı"
              min={s.enAz}
              max={s.enCok}
              step={s.birim === '%' ? 5 : 1}
              value={deger}
              disabled={mesgul}
              onChange={(e) => setTaslak(Number(e.target.value))}
              onPointerUp={birak}
              onKeyUp={tusBirak}
              onBlur={birak}
            />
            <span className="mono faint">{birimli(s.enCok)}</span>
            <span className="mono guc-deger">{birimli(deger)}</span>
          </div>
          <p className="guc-not">
            {mesgul
              ? 'Uygulanıyor…'
              : taslak !== null
                ? 'Bırakınca uygulanır.'
                : s.aktif
                  ? `Etkin; kaldırılırsa ${birimli(s.varsayilan)} değerine dönülür. Gateway yeniden başlayınca da korunur.`
                  : 'Kapalı: hiçbir ayar değiştirilmiyor. Etkinleştirmek için kaydırıcıyı çekip bırakın.'}{' '}
            {aciklama}
          </p>
        </>
      ) : (
        <p className="guc-not">{s.neden}</p>
      )}
    </div>
  );
}
