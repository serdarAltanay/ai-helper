import { useCallback, useEffect, useRef, useState } from 'react';
import type { DenetleyiciBilgisi, MotorBilgisi, RouterBilgisi, SunucuDurumu } from '@yonga/protocol';
import { api } from '../api.ts';
import { IconRefresh } from '../icons.tsx';
import { fmtBytes, fmtDateTime, fmtDuration } from '../util.ts';
import type { Notify } from '../App.tsx';

const MOTOR_DURUM: Record<MotorBilgisi['durum'], string> = {
  calisiyor: 'çalışıyor',
  baslatiliyor: 'başlatılıyor',
  durdu: 'durdu',
  hata: 'hata',
};

/** Denetleyici durum dosyasındaki değerler (packages/kurulum/src/sunucu.ts). */
const DENETLEYICI_DURUM: Record<string, string> = {
  baslatiliyor: 'başlatılıyor',
  calisiyor: 'çalışıyor',
  beklemede: 'beklemede',
  'yeniden-deneniyor': 'yeniden deneniyor',
  kapaniyor: 'kapanıyor',
};

const MODEL_DURUM: Record<string, string> = {
  loaded: 'yüklü',
  loading: 'yükleniyor',
  unloaded: 'boşaltılmış',
  sleeping: 'uykuda',
};

const mib = (n: number) => fmtBytes(n * 1048576);

function Meter({ value, max }: { value: number; max: number }) {
  const pct = max > 0 ? Math.min(100, Math.round((value / max) * 100)) : 0;
  return (
    <span className="meter">
      <span className="meter-bar" style={{ width: 120 }}>
        <span className={pct >= 90 ? 'hi' : ''} style={{ width: `${pct}%` }} />
      </span>
      <span className="mono">{pct}%</span>
    </span>
  );
}

/** İki adımlı onay: ilk tıklama düğmeyi "onayla"ya çevirir, 3 sn içinde ikinci tıklama uygular. */
function useArm(): [string | null, (key: string) => boolean] {
  const [armed, setArmed] = useState<string | null>(null);
  useEffect(() => {
    if (armed === null) return;
    const t = setTimeout(() => setArmed(null), 3000);
    return () => clearTimeout(t);
  }, [armed]);
  const fire = (key: string) => {
    if (armed === key) {
      setArmed(null);
      return true;
    }
    setArmed(key);
    return false;
  };
  return [armed, fire];
}

export function ServerTab({ notify }: { notify: Notify }) {
  const [data, setData] = useState<SunucuDurumu | null>(null);
  const [routers, setRouters] = useState<RouterBilgisi[] | null>(null);
  const [armed, arm] = useArm();
  const [busy, setBusy] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setData(await api.admin.sunucu());
    } catch (err) {
      notify((err as Error).message, true);
    }
  }, [notify]);

  const loadRouters = useCallback(async () => {
    try {
      setRouters(await api.admin.sunucuModeller());
    } catch (err) {
      notify((err as Error).message, true);
    }
  }, [notify]);

  useEffect(() => {
    void load();
    void loadRouters();
    const t1 = setInterval(() => void load(), 5000);
    const t2 = setInterval(() => void loadRouters(), 10_000);
    return () => {
      clearInterval(t1);
      clearInterval(t2);
    };
  }, [load, loadRouters]);

  async function restart(hedef: 'gateway' | 'motor', ad?: string) {
    const key = `${hedef}:${ad ?? ''}`;
    if (!arm(key)) return;
    setBusy(key);
    try {
      await api.admin.sunucuYenidenBaslat(hedef, ad);
      notify(
        hedef === 'gateway'
          ? 'Gateway yeniden başlatılıyor. Bağlantı birkaç saniye kopabilir.'
          : `${ad} motoru yeniden başlatılıyor. Büyük modelin yüklenmesi birkaç dakika sürebilir.`,
      );
      setTimeout(() => void load(), 1500);
    } catch (err) {
      notify((err as Error).message, true);
    } finally {
      setBusy(null);
    }
  }

  async function modelAction(r: RouterBilgisi, model: string, islem: 'yukle' | 'bosalt') {
    const key = `${r.kok}|${model}|${islem}`;
    setBusy(key);
    try {
      const res = await api.admin.sunucuModel(r.kok, model, islem);
      notify(res.not ?? `${model} ${islem === 'yukle' ? 'yükleniyor' : 'boşaltıldı'}.`);
      await loadRouters();
    } catch (err) {
      notify((err as Error).message, true);
    } finally {
      setBusy(null);
    }
  }

  const s = data?.sistem;
  return (
    <>
      <section className="section">
        <div className="section-head">
          <div>
            <h2>Donanım</h2>
            <p>Sunucu bilgisayarın anlık durumu (5 saniyede bir yenilenir). Sunucu monitörsüz çalışırken buradan izlenir.</p>
          </div>
        </div>
        {s && (
          <div className="panel kv">
            {s.gpular.length === 0 && (
              <>
                <div className="k">GPU</div>
                <div className="faint">{s.gpuHata ?? 'GPU bulunamadı'}</div>
              </>
            )}
            {s.gpular.map((g, i) => (
              <GpuRows key={i} i={i} g={g} multi={s.gpular.length > 1} />
            ))}
            <div className="k">RAM</div>
            <div className="row" style={{ gap: 14 }}>
              <Meter value={s.ramToplamMiB - s.ramBosMiB} max={s.ramToplamMiB} />
              <span className="mono">
                {mib(s.ramToplamMiB - s.ramBosMiB)} / {mib(s.ramToplamMiB)}
              </span>
            </div>
            <div className="k">Disk (veri)</div>
            <div className="row" style={{ gap: 14, minWidth: 0 }}>
              {s.disk ? (
                <>
                  <Meter value={s.disk.toplamMiB - s.disk.bosMiB} max={s.disk.toplamMiB} />
                  <span className="mono">
                    {mib(s.disk.bosMiB)} boş / {mib(s.disk.toplamMiB)}
                  </span>
                  <span className="mono faint" style={{ fontSize: 12, overflowWrap: 'anywhere' }}>
                    {s.disk.yol}
                  </span>
                </>
              ) : (
                <span className="faint">okunamadı</span>
              )}
            </div>
            <div className="k">İşlemci</div>
            <div className="mono">{s.cpu}</div>
            <div className="k">Çalışma süresi</div>
            <div className="mono">
              sistem {fmtDuration(s.sistemCalismaSn)} · Gateway {fmtDuration(s.gatewayCalismaSn)}
            </div>
          </div>
        )}
      </section>

      <SupervisorSection data={data} armed={armed} busy={busy} onRestart={(h, ad) => void restart(h, ad)} />

      <section className="section">
        <div className="section-head">
          <div>
            <h2>Yüklü modeller</h2>
            <p>
              Router modundaki llama-server'ın modelleri. Boşaltılan model ilk istekte yeniden yüklenir; büyük modeller GPU/RAM'i
              birlikte kullanamıyorsa önce birini boşaltın. Gateway aynı router'a giden istekleri tek kuyrukta tutar: bir model
              çalışırken bellekte olmayan başka bir modelin isteği, çalışanlar bitene dek bekler.
            </p>
          </div>
          <button className="btn ghost sm" onClick={() => void loadRouters()}>
            <IconRefresh size={14} /> Yenile
          </button>
        </div>
        {routers && routers.length === 0 && (
          <div className="panel panel-pad faint" style={{ fontSize: 13 }}>
            Router modunda çalışan bir model sunucusu bulunamadı.
          </div>
        )}
        {routers?.map((r) => (
          <div className="panel" key={r.kok} style={{ marginBottom: 12 }}>
            <div className="row" style={{ padding: '10px 14px', borderBottom: '1px solid var(--line)', gap: 10 }}>
              <strong>{r.ad}</strong>
              <span className="mono faint" style={{ fontSize: 12 }}>
                {r.kok}
              </span>
              <span className="grow" />
              {r.kuyruk.bekleyen > 0 && (
                <span className="badge" title="Gateway kuyruğunda bu router için bekleyen istek">
                  {r.kuyruk.bekleyen} bekliyor
                </span>
              )}
              <span className="badge">{r.kaynak === 'motor' ? 'denetleyici motoru' : 'model sunucusu adresi'}</span>
            </div>
            {r.hata ? (
              <div className="err-text" style={{ padding: '10px 14px' }}>
                {r.hata}
              </div>
            ) : (
              <table className="table">
                <thead>
                  <tr>
                    <th>Model</th>
                    <th>Durum</th>
                    <th className="num">İstek</th>
                    <th className="num">Bağlam</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {r.modeller.map((m) => {
                    const loaded = m.durum === 'loaded' || m.durum === 'loading' || m.durum === 'sleeping';
                    const islem = loaded ? 'bosalt' : 'yukle';
                    return (
                      <tr key={m.id}>
                        <td className="mono">{m.id}</td>
                        <td>
                          <span className="row" style={{ gap: 8 }}>
                            <span className={`dot ${m.durum === 'loaded' ? 'up' : m.durum === 'loading' ? 'unknown' : ''}`} />
                            {MODEL_DURUM[m.durum] ?? m.durum}
                          </span>
                        </td>
                        <td className="num mono" title="Gateway üzerinden şu an süren istek">
                          {r.kuyruk.calisan[m.id] ?? 0}
                        </td>
                        <td className="num mono">{m.nCtx ? m.nCtx.toLocaleString('tr-TR') : '—'}</td>
                        <td className="actions">
                          <button className="btn ghost sm" disabled={busy === `${r.kok}|${m.id}|${islem}`} onClick={() => void modelAction(r, m.id, islem)}>
                            {loaded ? 'Boşalt' : 'Yükle'}
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
          </div>
        ))}
      </section>

      <LogSection data={data} notify={notify} />
    </>
  );
}

function GpuRows({ g, i, multi }: { g: SunucuDurumu['sistem']['gpular'][number]; i: number; multi: boolean }) {
  return (
    <>
      <div className="k">{multi ? `GPU ${i}` : 'GPU'}</div>
      <div>{g.ad}</div>
      <div className="k">VRAM</div>
      <div className="row" style={{ gap: 14 }}>
        {g.bellekToplamMiB ? (
          <>
            <Meter value={g.bellekKullanilanMiB ?? 0} max={g.bellekToplamMiB} />
            <span className="mono">
              {mib(g.bellekKullanilanMiB ?? 0)} / {mib(g.bellekToplamMiB)}
            </span>
          </>
        ) : (
          <span className="faint">—</span>
        )}
      </div>
      <div className="k">Kullanım · sıcaklık</div>
      <div className="mono">
        {g.kullanimYuzde !== null ? `%${g.kullanimYuzde}` : '—'} · {g.sicaklikC !== null ? `${g.sicaklikC} °C` : '—'}
      </div>
    </>
  );
}

function SupervisorSection({
  data,
  armed,
  busy,
  onRestart,
}: {
  data: SunucuDurumu | null;
  armed: string | null;
  busy: string | null;
  onRestart: (hedef: 'gateway' | 'motor', ad?: string) => void;
}) {
  const d: DenetleyiciBilgisi | null = data?.denetleyici ?? null;
  const armedStyle = { color: 'var(--err)', borderColor: 'var(--err)' };
  return (
    <section className="section">
      <div className="section-head">
        <div>
          <h2>Denetleyici ve motorlar</h2>
          <p>
            Denetleyici, model motorlarını (llama-server) ve Gateway'i çalıştırır, çökeni yeniden başlatır. Yeniden başlatma komutları
            ona iletilir ve denetim kaydına düşer.
          </p>
        </div>
        {d && (
          <button
            className={`btn sm${armed === 'gateway:' ? ' danger' : ''}`}
            style={armed === 'gateway:' ? armedStyle : undefined}
            disabled={!d.calisiyor || busy === 'gateway:'}
            onClick={() => onRestart('gateway')}
          >
            {armed === 'gateway:' ? "Gateway'i yeniden başlatmayı onayla" : "Gateway'i yeniden başlat"}
          </button>
        )}
      </div>
      {data && !d && (
        <div className="panel panel-pad" style={{ fontSize: 13 }}>
          <div>Denetleyici yok (geliştirme ortamı).</div>
          <div className="faint" style={{ marginTop: 4 }}>
            Aranan klasör: <span className="mono">{data.denetleyiciDizini}</span> — kurulu sistemde <span className="mono">denetleyici.json</span> burada
            bulunur (Gateway yapılandırmasında <span className="mono">supervisorDir</span>).
          </div>
        </div>
      )}
      {d && (
        <div className="panel">
          <div className="kv">
            <div className="k">Durum</div>
            <div className="row" style={{ gap: 8 }}>
              <span className={`dot ${d.calisiyor ? 'up' : 'down'}`} />
              {d.calisiyor ? (d.durum ? (DENETLEYICI_DURUM[d.durum] ?? d.durum) : 'çalışıyor') : 'çalışmıyor (durum dosyası eski ya da süreç yok)'}
              {d.calisiyor && <span className="faint mono" style={{ fontSize: 12 }}>pid {d.pid}</span>}
            </div>
            <div className="k">Gateway</div>
            <div className="mono">
              {d.surum ?? '?'} · {d.hazir ? 'hazır' : 'hazır değil'}
              {d.port ? ` · port ${d.port}` : ''}
              {d.yenidenBaslatma ? ` · ${d.yenidenBaslatma} kez yeniden başlatıldı` : ''}
            </div>
            {d.sonHata && (
              <>
                <div className="k">Son hata</div>
                <div className="err-text mono" style={{ fontSize: 12 }}>
                  {d.sonHata}
                </div>
              </>
            )}
            {d.motorHatasi && (
              <>
                <div className="k">motor.json</div>
                <div className="err-text mono" style={{ fontSize: 12 }}>
                  {d.motorHatasi}
                </div>
              </>
            )}
            <div className="k">Başlangıç</div>
            <div className="mono">{d.baslangic ? fmtDateTime(d.baslangic) : '—'}</div>
          </div>
          <table className="table">
            <thead>
              <tr>
                <th style={{ width: 30 }} />
                <th>Motor</th>
                <th>Durum</th>
                <th className="num">Port</th>
                <th className="num">Pid</th>
                <th>Başlama</th>
                <th>Son hata</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {d.motorlar.map((m) => {
                const key = `motor:${m.ad}`;
                return (
                  <tr key={m.ad}>
                    <td>
                      <span
                        className={`dot ${m.durum === 'calisiyor' ? 'up' : m.durum === 'baslatiliyor' ? 'unknown' : m.durum === 'hata' ? 'down' : ''}`}
                        style={{ display: 'inline-block' }}
                      />
                    </td>
                    <td>
                      {m.ad} {m.router && <span className="badge">router</span>}
                    </td>
                    <td>{MOTOR_DURUM[m.durum]}</td>
                    <td className="num mono">{m.port}</td>
                    <td className="num mono">{m.pid ?? '—'}</td>
                    <td className="mono" style={{ fontSize: 12.5 }}>
                      {m.baslama && m.durum !== 'durdu' ? fmtDateTime(m.baslama) : '—'}
                    </td>
                    <td className="wrap faint" style={{ fontSize: 12 }}>
                      {m.sonHata ?? ''}
                      {m.yenidenBaslatma ? ` (${m.yenidenBaslatma} kez yeniden başladı)` : ''}
                    </td>
                    <td className="actions">
                      <button
                        className={`btn sm ${armed === key ? 'danger' : 'ghost'}`}
                        style={armed === key ? armedStyle : undefined}
                        disabled={!d.calisiyor || busy === key}
                        onClick={() => onRestart('motor', m.ad)}
                      >
                        {armed === key ? 'Onayla' : 'Yeniden başlat'}
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          {d.motorlar.length === 0 && <div className="table-empty">Motor tanımlı değil (sunucu\motor\motor.json yok).</div>}
        </div>
      )}
    </section>
  );
}

function LogSection({ data, notify }: { data: SunucuDurumu | null; notify: Notify }) {
  const [file, setFile] = useState('');
  const [lines, setLines] = useState<string[] | null>(null);
  const preRef = useRef<HTMLPreElement>(null);
  const files = data?.gunlukler ?? [];

  // İlk açılışta en son Gateway günlüğü seçilir.
  useEffect(() => {
    if (file || !files.length) return;
    setFile((files.find((f) => f.ad.startsWith('gateway-')) ?? files[0]!).ad);
  }, [files, file]);

  const load = useCallback(async () => {
    if (!file) return;
    try {
      setLines((await api.admin.sunucuGunluk(file, 200)).satirlar);
    } catch (err) {
      notify((err as Error).message, true);
    }
  }, [file, notify]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    const el = preRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [lines]);

  return (
    <section className="section">
      <div className="section-head">
        <div>
          <h2>Günlükler</h2>
          <p>Seçilen günlüğün son 200 satırı. Günlükler denetleyici klasöründeki gunluk\ altında 30 gün tutulur.</p>
        </div>
      </div>
      {files.length === 0 ? (
        <div className="panel panel-pad faint" style={{ fontSize: 13 }}>
          Günlük dosyası yok.
        </div>
      ) : (
        <div className="panel">
          <div className="row" style={{ padding: '8px 10px', borderBottom: '1px solid var(--line)', gap: 8 }}>
            <select className="select" value={file} onChange={(e) => setFile(e.target.value)}>
              {files.map((f) => (
                <option key={f.ad} value={f.ad}>
                  {f.ad} — {fmtBytes(f.boyut)}
                </option>
              ))}
            </select>
            <span className="grow" />
            <button className="btn ghost sm" onClick={() => void load()}>
              <IconRefresh size={14} /> Yenile
            </button>
          </div>
          <pre
            ref={preRef}
            className="mono"
            style={{ margin: 0, padding: '10px 14px', maxHeight: 460, overflow: 'auto', fontSize: 12, lineHeight: 1.55, background: 'var(--code-bg)', whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}
          >
            {lines === null ? 'Yükleniyor…' : lines.length ? lines.join('\n') : '(boş)'}
          </pre>
        </div>
      )}
    </section>
  );
}
