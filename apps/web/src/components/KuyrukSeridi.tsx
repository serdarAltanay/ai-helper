// Kullanıcının gördüğü kuyruk durumu: sunucu modelleri paylaşıldığı için başkalarının istekleri varken yazma
// kutusunun üstünde görünür. Yalnızca kendi isteği çalışıyorsa ya da sunucu boşsa hiçbir şey göstermez.
import { useEffect, useState } from 'react';
import type { KuyrukGorunumu } from '@yonga/protocol';
import { api } from '../api.ts';

type Is = KuyrukGorunumu['isler'][number];

/** `mesgul`: kullanıcının süren bir isteği var (sık yoklanır). `kapali`: istek sunucuya gitmiyor (CLI modeli). */
export function KuyrukSeridi({ mesgul, kapali }: { mesgul: boolean; kapali: boolean }) {
  const [isler, setIsler] = useState<Is[]>([]);

  useEffect(() => {
    if (kapali) {
      setIsler([]);
      return;
    }
    let acik = true;
    let t: ReturnType<typeof setTimeout>;
    const tur = async () => {
      if (!document.hidden) {
        // Gateway erişilemiyorsa ya da eski sürümse şerit gösterilmez.
        const g = await api.kuyruk().catch(() => null);
        if (!acik) return;
        setIsler(g?.isler ?? []);
      }
      t = setTimeout(() => void tur(), mesgul ? 1500 : 6000);
    };
    void tur();
    return () => {
      acik = false;
      clearTimeout(t);
    };
  }, [mesgul, kapali]);

  if (!isler.some((i) => !i.benim || i.durum === 'bekliyor')) return null;
  const benim = isler.find((i) => i.benim && i.durum === 'bekliyor') ?? isler.find((i) => i.benim);
  const sira = benim ? isler.filter((i) => i.hat === benim.hat) : isler;
  const calisan = sira.filter((i) => i.durum === 'calisiyor');
  const bekleyen = sira.filter((i) => i.durum === 'bekliyor');

  const metin =
    benim?.durum === 'bekliyor'
      ? `Sıranız ${benim.sira}/${bekleyen.length} · önünüzde ${calisan.length + benim.sira! - 1} istek`
      : benim
        ? `İsteğiniz çalışıyor · ${bekleyen.length ? `arkanızda ${bekleyen.length} istek bekliyor` : `${calisan.length - 1} istek daha çalışıyor`}`
        : `Sunucuda ${calisan.length} istek çalışıyor${bekleyen.length ? `, ${bekleyen.length} istek bekliyor` : ''}`;

  return (
    <div className="kuyruk-serit" role="status">
      <ol aria-label="Kuyruk">
        {[...calisan, ...bekleyen].slice(0, 12).map((i) => (
          <li
            key={i.id}
            className={`${i.durum}${i.benim ? ' benim' : ''}`}
            title={`${i.benim ? 'Sizin isteğiniz' : 'Başka bir istek'} · ${i.model} · ${i.sn} sn ${i.durum === 'calisiyor' ? 'çalışıyor' : 'bekliyor'}`}
          >
            {i.benim ? 'siz' : i.durum === 'calisiyor' ? '' : i.sira}
          </li>
        ))}
        {sira.length > 12 && <li className="fazla">+{sira.length - 12}</li>}
      </ol>
      <span>
        {metin}
        {benim?.neden && <span className="faint"> · {benim.neden}</span>}
      </span>
    </div>
  );
}
