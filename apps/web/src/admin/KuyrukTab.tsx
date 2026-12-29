// Yönetim → İş kuyruğu: model sunucusu başına çalışan ve bekleyen istekler, son biten istekler.
import { useEffect, useState } from 'react';
import type { IstekTuru, KuyrukAyrintisi, KuyrukIsi } from '@yonga/protocol';
import { api } from '../api.ts';
import { fmtDateTime } from '../util.ts';

const TUR: Record<IstekTuru, string> = {
  sohbet: 'Sohbet',
  ajan: 'Ajan',
  is: 'Ajan işi (arka plan)',
  api: 'API',
  gorsel: 'Görsel üretimi',
  dokuman: 'Doküman arama / vektör',
};

const sure = (sn: number) => (sn < 60 ? `${sn} sn` : sn < 3600 ? `${Math.floor(sn / 60)} dk ${sn % 60} sn` : `${Math.floor(sn / 3600)} sa ${Math.floor((sn % 3600) / 60)} dk`);

export function KuyrukTab() {
  const [d, setD] = useState<KuyrukAyrintisi | null>(null);
  const [hata, setHata] = useState<string | null>(null);

  useEffect(() => {
    let acik = true;
    let t: ReturnType<typeof setTimeout>;
    const tur = async () => {
      if (!document.hidden) {
        try {
          const yeni = await api.admin.kuyruk();
          if (!acik) return;
          setD(yeni);
          setHata(null);
        } catch (err) {
          if (!acik) return;
          setHata((err as Error).message);
        }
      }
      t = setTimeout(() => void tur(), 1500);
    };
    void tur();
    return () => {
      acik = false;
      clearTimeout(t);
    };
  }, []);

  if (!d) return <div className="faint">{hata ?? 'Yükleniyor…'}</div>;
  const isler = d.hatlar.flatMap((h) => h.isler);
  const calisan = isler.filter((i) => i.durum === 'calisiyor').length;

  return (
    <>
      {hata && <div className="err-text" style={{ marginBottom: 12 }}>Kuyruk okunamıyor: {hata}</div>}
      <section className="section">
        <div className="section-head">
          <div>
            <h2>İş kuyruğu</h2>
            <p>
              Aynı model sunucusuna giden istekler tek sıradadır. Sohbet ve ajan istekleri, ajanın arka plan işlerinin önüne geçer.
              İstemcide kurulu CLI modellerinin istekleri sunucuya uğramaz, burada görünmez.
            </p>
          </div>
        </div>
        <div className="panel kuyruk-ozet">
          <Ozet sayi={String(calisan)} ad="çalışıyor" />
          <Ozet sayi={String(isler.length - calisan)} ad="bekliyor" />
          <Ozet sayi={String(d.ozet.adet)} ad="son 1 saatte biten" />
          <Ozet sayi={sure(Math.round(d.ozet.ortBeklemeSn))} ad="ortalama bekleme" />
          <Ozet sayi={sure(d.ozet.enUzunBeklemeSn)} ad="en uzun bekleme" />
          <Ozet sayi={sure(Math.round(d.ozet.ortSureSn))} ad="ortalama süre" />
        </div>
      </section>

      {d.hatlar.map((h) => (
        <section className="section" key={h.adres}>
          <div className="panel">
            <div className="kuyruk-hat">
              <strong>{h.sunucular.map((s) => s.ad).join(' · ') || h.adres}</strong>
              <span className="mono faint">{h.adres}</span>
              <span className="grow" />
              {h.sunucular.map((s) => (
                <span className="badge" key={s.ad} title={`${s.ad}: aynı anda en çok ${s.sinir || 'sınırsız'} istek`}>
                  {h.sunucular.length > 1 ? `${s.ad} ` : ''}
                  {s.calisan}/{s.sinir || '∞'}
                </span>
              ))}
            </div>
            {h.isler.length === 0 ? (
              <div className="panel-pad faint" style={{ fontSize: 13 }}>Boş: istek yok.</div>
            ) : (
              <table className="table">
                <thead>
                  <tr>
                    <th style={{ width: 110 }}>Sıra</th>
                    <th>İstemci</th>
                    <th>Tür</th>
                    <th>Model</th>
                    <th className="num">Bekleme</th>
                    <th className="num">Çalışma</th>
                  </tr>
                </thead>
                <tbody>
                  {h.isler.map((i) => (
                    <Satir key={i.id} i={i} />
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </section>
      ))}

      <section className="section">
        <div className="section-head">
          <div>
            <h2>Son biten istekler</h2>
            <p>En yeni 50 istek. Bellekte tutulur; Gateway yeniden başlayınca sıfırlanır. Kalıcı kayıt: Denetim sekmesi.</p>
          </div>
        </div>
        <div className="panel">
          {d.gecmis.length === 0 ? (
            <div className="panel-pad faint" style={{ fontSize: 13 }}>Henüz biten istek yok.</div>
          ) : (
            <table className="table">
              <thead>
                <tr>
                  <th>Bitiş</th>
                  <th>İstemci</th>
                  <th>Tür</th>
                  <th>Model</th>
                  <th className="num">Bekleme</th>
                  <th className="num">Çalışma</th>
                </tr>
              </thead>
              <tbody>
                {d.gecmis.map((k) => (
                  <tr key={k.id}>
                    <td className="mono">{fmtDateTime(k.bitis)}</td>
                    <td>
                      <Istemci k={k} />
                    </td>
                    <td>{TUR[k.tur]}</td>
                    <td>{k.model}</td>
                    <td className="num mono">{sure(k.beklemeSn)}</td>
                    <td className="num mono">{k.sureSn === null ? 'sıradan ayrıldı' : sure(k.sureSn)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </section>
    </>
  );
}

function Ozet({ sayi, ad }: { sayi: string; ad: string }) {
  return (
    <div>
      <div className="kuyruk-sayi">{sayi}</div>
      <div className="faint">{ad}</div>
    </div>
  );
}

function Istemci({ k }: { k: { istemci: string | null; ip: string | null } }) {
  return (
    <>
      {k.istemci ?? k.ip ?? 'sunucu'}
      {k.istemci && k.ip && <span className="mono faint"> {k.ip}</span>}
    </>
  );
}

function Satir({ i }: { i: KuyrukIsi }) {
  return (
    <>
      <tr>
        <td>
          <span className="row" style={{ gap: 8 }}>
            <span className={`sq${i.durum === 'calisiyor' ? ' busy' : ''}`} />
            {i.durum === 'calisiyor' ? 'çalışıyor' : `${i.sira}. sırada`}
          </span>
        </td>
        <td>
          <Istemci k={i} />
        </td>
        <td>{TUR[i.tur]}</td>
        <td title={i.profil ? `profil: ${i.profil}` : undefined}>{i.model}</td>
        <td className="num mono">{sure(i.beklemeSn)}</td>
        <td className="num mono">{i.sureSn === null ? '—' : sure(i.sureSn)}</td>
      </tr>
      {i.neden && (
        <tr className="kuyruk-neden">
          <td />
          <td colSpan={5} className="faint">
            {i.neden}
          </td>
        </tr>
      )}
    </>
  );
}
