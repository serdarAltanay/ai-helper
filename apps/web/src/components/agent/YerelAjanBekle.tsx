import { useEffect, useRef, useState } from 'react';
import { api } from '../../api.ts';

/** Sayfaya geri tuşuyla dönüldüyse ilk gösterimde yerel adrese kendiliğinden geçilmez; yoksa geri tuşu çalışmazdı. */
let geriDonuldu = (performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming | undefined)?.type === 'back_forward';

export const yerelAdres = (port: number, sayfa = '#/ajan') => `http://127.0.0.1:${port}/${sayfa}`;

/**
 * Sayfa Gateway'den açıldı: ajan dosyalara bu bilgisayardaki yerel süreç üzerinden eriştiği için arayüz yerel adreste
 * çalışır. Yerel ajan açıksa sayfa kendiliğinden oraya geçer; kapalıysa tek düğmeyle başlatılır, terminal gerekmez.
 */
export function YerelAjanBekle({ status }: { status: 'yok' | 'anahtar' }) {
  const [port, setPort] = useState<number | null>(null);
  const [soruldu, setSoruldu] = useState(false);
  const [baslatildi, setBaslatildi] = useState(false);
  const [geciliyor, setGeciliyor] = useState(false);
  const bekleniyor = useRef(false);

  useEffect(() => {
    if (status !== 'yok') return;
    let live = true;
    // Gösterim başına bir kez geçilir: tarayıcının bellekten geri getirdiği sayfa yeniden yönlendirmesin.
    let gecilir = !geriDonuldu;
    geriDonuldu = false;
    const bak = async () => {
      const p = await api
        .istemci()
        .then((i) => i.ajan?.port ?? null)
        .catch(() => null);
      if (!live) return;
      setPort(p);
      setSoruldu(true);
      if (p === null) return;
      if (!gecilir && !bekleniyor.current) return;
      gecilir = false;
      bekleniyor.current = false;
      setGeciliyor(true);
      location.assign(yerelAdres(p));
    };
    void bak();
    const t = setInterval(() => void bak(), 2000);
    return () => {
      live = false;
      clearInterval(t);
    };
  }, [status]);

  function baslat() {
    bekleniyor.current = true;
    setBaslatildi(true);
    // Kurulumun kaydettiği yonga: bağlantısı yerel ajanı arka planda açar; tarayıcı bir kez izin sorar.
    location.href = 'yonga:baslat';
  }

  if (status === 'yok' && (!soruldu || geciliyor)) {
    return (
      <div className="empty">
        <div className="empty-inner faint">{geciliyor ? 'Ajan yerel adreste açılıyor…' : null}</div>
      </div>
    );
  }

  return (
    <>
      <div className="topbar">
        <span className="topbar-title faint">Ajan</span>
      </div>
      <div className="empty">
        <div className="empty-inner" style={{ maxWidth: 620 }}>
          {port !== null ? (
            <>
              <h1>Yerel ajan hazır</h1>
              <p className="muted">Ajan, dosyalarınıza bu bilgisayarda çalışan yerel süreç üzerinden erişir; arayüzü yerel adreste açılır. Sohbet geçmişiniz orada da aynıdır.</p>
              <a className="btn primary" href={yerelAdres(port)}>
                Ajanı aç
              </a>
            </>
          ) : (
            <>
              <h1>{status === 'anahtar' ? 'Yerel ajan bu tarayıcıyı tanımadı' : 'Yerel ajan kapalı'}</h1>
              <p className="muted">
                {status === 'anahtar'
                  ? 'Yerel arayüz yalnızca bu Windows kullanıcısının tarayıcısına açılır. Başlat menüsündeki Yonga kısayolu sayfayı doğru anahtarla açar.'
                  : 'Ajan, seçtiğiniz klasörde dosya okuyup komut çalıştırdığı için bu bilgisayardaki yerel süreçle çalışır. Başlatın; hazır olunca bu sayfa kendiliğinden oraya geçer.'}
              </p>
              {status === 'yok' && (
                <div className="row" style={{ gap: 10, margin: '4px 0 18px' }}>
                  <button className="btn primary" onClick={baslat}>
                    Yerel ajanı başlat
                  </button>
                  {baslatildi && <span className="faint">bekleniyor… (tarayıcı izin sorarsa onaylayın)</span>}
                </div>
              )}
              <div className="panel panel-pad steps">
                <div className="step">
                  <span className="step-n mono">1</span>
                  <div>
                    Düğme bir şey yapmıyorsa Başlat menüsünden <b>Yonga</b> kısayolunu açın.
                  </div>
                </div>
                <div className="step">
                  <span className="step-n mono">2</span>
                  <div>
                    Yonga bu bilgisayarda kurulu değilse yöneticinizden istemci kurulumunu isteyin. Windows ile birlikte açılması için:{' '}
                    <span className="mono">yonga-kurulum yerel-ajan ac</span>
                  </div>
                </div>
              </div>
            </>
          )}
        </div>
      </div>
    </>
  );
}
