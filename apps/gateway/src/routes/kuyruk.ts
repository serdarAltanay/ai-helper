// Kuyruk görünümleri.
//   GET /api/kuyruk         herkes: şu an çalışan ve bekleyen istekler; başkalarınınki kimliksiz
//   GET /api/admin/kuyruk   yönetici: model sunucusu başına istekler (kim, ne, ne kadardır) ve son biten istekler
import type { FastifyInstance } from 'fastify';
import type { KuyrukAyrintisi, KuyrukGorunumu, KuyrukIsi } from '@yonga/protocol';
import type { Deps } from '../deps.ts';
import type { Sahip } from '../istemci.ts';
import type { KuyrukKaydi } from '../kuyruk.ts';
import { rootOf } from '../baglam.ts';
import { requireAdmin } from '../security.ts';

const SAAT = 3_600_000;
const GECMIS_ADEDI = 50;
const saniye = (ms: number) => Math.max(0, Math.round(ms / 1000));
const ortalama = (d: number[]) => (d.length ? Math.round((d.reduce((a, b) => a + b, 0) / d.length) * 10) / 10 : 0);

const benimMi = (k: KuyrukKaydi, s: Sahip): boolean =>
  k.kim !== null && (s.istemciId !== null ? k.kim.istemciId === s.istemciId : k.kim.istemciId === null && k.kim.ip === s.ip);

export function kuyrukRoutes(app: FastifyInstance, deps: Deps): void {
  const { db, registry } = deps;

  /** Kullanıcının tanıyacağı ad: aynı model sunucusundaki kaydın etiketi. */
  const etiketler = () => {
    const m = new Map<string, string>();
    for (const r of registry.rows()) m.set(`${rootOf(r.base_url)}|${r.model}`, r.etiket || r.name);
    return (hat: string, model: string) => m.get(`${hat}|${model}`) ?? model;
  };

  app.get('/api/kuyruk', async (req): Promise<KuyrukGorunumu> => {
    const simdi = Date.now();
    const etiket = etiketler();
    const hatlar = new Map<string, number>();
    const isler: KuyrukGorunumu['isler'] = [];
    for (const k of registry.kuyruk.isler()) {
      // Vektörleme ve arama sıralaması ayrı küçük modellerde çalışır; kullanıcının beklediği sıra değildir.
      if (k.kim?.tur === 'dokuman') continue;
      if (!hatlar.has(k.hat)) hatlar.set(k.hat, hatlar.size + 1);
      const benim = benimMi(k, req.ctx.sahip);
      isler.push({
        id: k.id,
        hat: hatlar.get(k.hat)!,
        durum: k.basla === null ? 'bekliyor' : 'calisiyor',
        benim,
        tur: k.kim?.tur ?? 'api',
        model: etiket(k.hat, k.model),
        sira: k.sira,
        sn: saniye(simdi - (k.basla ?? k.giris)),
        neden: benim ? k.sebep : null,
      });
    }
    return { isler };
  });

  app.get('/api/admin/kuyruk', { preHandler: requireAdmin(db) }, async (): Promise<KuyrukAyrintisi> => {
    const simdi = Date.now();
    const etiket = etiketler();
    const ortak = (k: KuyrukKaydi) => ({
      id: k.id,
      tur: k.kim?.tur ?? ('api' as const),
      oncelik: k.oncelik,
      istemci: k.kim?.ad ?? null,
      ip: k.kim?.ip ?? null,
      profil: k.profil,
      model: etiket(k.hat, k.model),
    });

    const hatlar = new Map<string, KuyrukAyrintisi['hatlar'][number]>();
    const hatAl = (adres: string) => {
      let h = hatlar.get(adres);
      if (!h) hatlar.set(adres, (h = { adres, sunucular: [], isler: [] }));
      return h;
    };
    for (const r of registry.rows()) {
      if (!r.enabled) continue;
      const q = registry.kuyruk.durum(r.id);
      hatAl(rootOf(r.base_url)).sunucular.push({ ad: r.etiket || r.name, model: r.model, sinir: r.max_concurrent, calisan: q.aktif, bekleyen: q.bekleyen });
    }
    for (const k of registry.kuyruk.isler()) {
      const is: KuyrukIsi = {
        ...ortak(k),
        durum: k.basla === null ? 'bekliyor' : 'calisiyor',
        sira: k.sira,
        beklemeSn: saniye((k.basla ?? simdi) - k.giris),
        sureSn: k.basla === null ? null : saniye(simdi - k.basla),
        neden: k.sebep,
      };
      hatAl(k.hat).isler.push(is);
    }

    const biten = registry.kuyruk.gecmis();
    const saat = biten.filter((k) => simdi - k.bitis! < SAAT);
    const bekleme = saat.map((k) => ((k.basla ?? k.bitis!) - k.giris) / 1000);
    return {
      hatlar: [...hatlar.values()],
      gecmis: biten.slice(0, GECMIS_ADEDI).map((k) => ({
        ...ortak(k),
        beklemeSn: saniye((k.basla ?? k.bitis!) - k.giris),
        sureSn: k.basla === null ? null : saniye(k.bitis! - k.basla),
        bitis: new Date(k.bitis!).toISOString(),
        sonuc: k.sonuc ?? 'bitti',
      })),
      ozet: {
        adet: saat.length,
        bekleyen: bekleme.filter((s) => s >= 1).length,
        ortBeklemeSn: ortalama(bekleme),
        enUzunBeklemeSn: Math.round(Math.max(0, ...bekleme)),
        ortSureSn: ortalama(saat.filter((k) => k.basla !== null).map((k) => (k.bitis! - k.basla!) / 1000)),
      },
    };
  });
}
