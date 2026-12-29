// Seçili model bu bilgisayardaki bir CLI kaynağıysa ve kaynak şu an kullanılamıyorsa (program açık değil, komut kurulu
// değil, anahtar yok, hizmete ulaşılamıyor) yazma kutusunun üstünde söylenir; kullanıcı bunu istek hata verince öğrenmesin.
import { useEffect, useState } from 'react';
import type { CliDurumu } from '@yonga/protocol';
import { agentApi, cliModeliMi } from '../api.ts';

export function CliUyarisi({ model }: { model: string | null | undefined }) {
  const ad = cliModeliMi(model) ? model!.slice(4).split('/')[0]! : null;
  const [sorun, setSorun] = useState<CliDurumu | null>(null);
  const [bakiliyor, setBakiliyor] = useState(false);
  const [tur, setTur] = useState(0);

  useEffect(() => {
    setSorun(null);
    if (!ad) return;
    let acik = true;
    let t: ReturnType<typeof setTimeout>;
    const bak = async (taze: boolean) => {
      if (!document.hidden) {
        const l = await agentApi.cliDurumlari(ad, taze).catch(() => null);
        if (!acik) return;
        setBakiliyor(false);
        if (l) setSorun(l.find((d) => d.durum !== 'hazir') ?? (l.length ? null : { ad, durum: 'yok', metin: `"${ad}" kaynağı kapalı ya da silinmiş.` }));
      }
      t = setTimeout(() => void bak(false), 20_000);
    };
    void bak(tur > 0);
    return () => {
      acik = false;
      clearTimeout(t);
    };
  }, [ad, tur]);

  if (!sorun) return null;
  return (
    <div className="notice cli-uyari" role="status">
      <span className="grow">{sorun.metin}</span>
      <button
        className="linkbtn"
        disabled={bakiliyor}
        onClick={() => {
          setBakiliyor(true);
          setTur((n) => n + 1);
        }}
      >
        {bakiliyor ? 'Bakılıyor…' : 'Yeniden bak'}
      </button>
      <a href="#/bilgisayar">Ayarlar</a>
    </div>
  );
}
