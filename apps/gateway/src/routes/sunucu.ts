// Yönetim → Sunucu: donanım, denetleyici ve motorlar, router'daki modeller, günlükler, yeniden başlatma.
// Tüm uçlar yönetici oturumu ister; eylemler denetim kaydına düşer.
//
//   GET  /api/admin/sunucu                      sistem + denetleyici + günlük listesi
//   GET  /api/admin/sunucu/olcum                canlı ölçümler ve güç sınırı durumu (izleme.ts, guc.ts)
//   PUT  /api/admin/sunucu/guc                  {hedef: "cpu", deger: 80} | {hedef: "gpu", uuid, deger: 120} (null: kaldır)
//   GET  /api/admin/sunucu/modeller             router modundaki llama-server'lar ve modelleri
//   POST /api/admin/sunucu/model                {kok, model, islem: "yukle" | "bosalt"}
//   POST /api/admin/sunucu/yeniden-baslat       {hedef: "gateway"} | {hedef: "motor", ad}
//   GET  /api/admin/sunucu/gunluk?dosya=&satir= son satırlar (varsayılan 200)
import type { FastifyInstance } from 'fastify';
import type { CanliOlcum, RouterBilgisi, SunucuDurumu } from '@yonga/protocol';
import type { Deps } from '../deps.ts';
import { audit } from '../audit.ts';
import { requireAdmin } from '../security.ts';
import { headersFor } from '../backends.ts';
import { parseRouterModels, rootOf } from '../baglam.ts';
import { GucHatasi, GucYonetimi } from '../guc.ts';
import { Izleme } from '../izleme.ts';
import { listLogs, readSupervisor, systemInfo, tailLog, writeCommand } from '../sunucu.ts';

interface RouterKaynagi {
  ad: string;
  kok: string;
  kaynak: 'motor' | 'backend';
  apiKey: string;
}

export function sunucuRoutes(app: FastifyInstance, deps: Deps): void {
  const { db, cfg, registry } = deps;
  const guard = { preHandler: requireAdmin(db) };
  const dir = cfg.supervisorDir;

  /**
   * Router kaynakları: denetleyicideki router motorları (127.0.0.1:<port>); denetleyici yoksa model sunucusu
   * adreslerinden router biçiminde /models yanıtı verenler (elle başlatılmış llama-server, geliştirme).
   */
  function kaynaklar(): RouterKaynagi[] {
    const st = readSupervisor(dir);
    const motor = (st?.motorlar ?? []).filter((m) => m.router && m.port > 0);
    if (motor.length) return motor.map((m) => ({ ad: m.ad, kok: `http://127.0.0.1:${m.port}`, kaynak: 'motor' as const, apiKey: '' }));
    const seen = new Map<string, RouterKaynagi>();
    for (const b of registry.rows()) {
      if (!b.enabled) continue;
      const kok = rootOf(b.base_url);
      if (!seen.has(kok)) seen.set(kok, { ad: new URL(kok).host, kok, kaynak: 'backend', apiKey: b.api_key });
    }
    return [...seen.values()];
  }

  async function routerlar(): Promise<RouterBilgisi[]> {
    const list = kaynaklar();
    const results = await Promise.all(
      list.map(async (k): Promise<RouterBilgisi | null> => {
        try {
          const res = await fetch(`${k.kok}/models`, { headers: headersFor({ api_key: k.apiKey }), signal: AbortSignal.timeout(3000) });
          if (!res.ok) {
            await res.body?.cancel();
            throw new Error(`HTTP ${res.status}`);
          }
          const modeller = parseRouterModels(await res.json());
          if (!modeller) return k.kaynak === 'motor' ? { ad: k.ad, kok: k.kok, kaynak: k.kaynak, modeller: [], hata: 'Router biçiminde yanıt vermedi.', kuyruk: registry.kuyruk.hatDurumu(k.kok) } : null;
          return { ad: k.ad, kok: k.kok, kaynak: k.kaynak, modeller, hata: null, kuyruk: registry.kuyruk.hatDurumu(k.kok) };
        } catch (err) {
          // Backend adreslerinden tahmin edilenlerde erişilemeyen router listelenmez; motorlarda hata gösterilir.
          if (k.kaynak === 'backend') return null;
          const e = err as Error;
          return { ad: k.ad, kok: k.kok, kaynak: k.kaynak, modeller: [], hata: e.name === 'TimeoutError' ? 'zaman aşımı' : e.message, kuyruk: registry.kuyruk.hatDurumu(k.kok) };
        }
      }),
    );
    return results.filter((r): r is RouterBilgisi => r !== null);
  }

  app.get('/api/admin/sunucu', guard, async (): Promise<SunucuDurumu> => ({
    sistem: await systemInfo({ nvidiaSmi: cfg.nvidiaSmi, diskPath: cfg.dataDir }),
    denetleyici: readSupervisor(dir),
    denetleyiciDizini: dir,
    gunlukler: listLogs(dir),
  }));

  const izleme = new Izleme({ nvidiaSmi: cfg.nvidiaSmi, diskPath: cfg.dataDir });
  const guc = new GucYonetimi(db, { nvidiaSmi: cfg.nvidiaSmi, supervisorDir: dir, gpular: () => izleme.gpular() });
  app.addHook('onReady', async () => {
    void guc.acilista((s) => app.log.info(s)).catch((err: Error) => app.log.warn(`güç sınırı okunamadı: ${err.message}`));
  });
  app.addHook('onClose', async () => izleme.kapat());

  const olcum = async (): Promise<CanliOlcum> => {
    const o = await izleme.oku();
    return { ...o, guc: await guc.durum(o.gpular) };
  };
  app.get('/api/admin/sunucu/olcum', guard, olcum);

  app.put<{ Body: { hedef?: string; uuid?: string; deger?: number | null } }>('/api/admin/sunucu/guc', guard, async (req, reply) => {
    const { hedef, uuid, deger } = req.body ?? {};
    if (deger !== null && typeof deger !== 'number') return reply.code(400).send({ error: 'deger bir sayı ya da null olmalı.' });
    const ad = hedef === 'cpu' ? 'CPU' : `GPU ${uuid ?? ''}`;
    try {
      if (hedef === 'cpu') await guc.cpuAyarla(deger);
      else if (hedef === 'gpu' && typeof uuid === 'string') await guc.gpuAyarla(uuid, deger);
      else return reply.code(400).send({ error: 'hedef "cpu" ya da "gpu" (uuid ile) olmalı.' });
    } catch (err) {
      if (!(err instanceof GucHatasi)) throw err;
      audit(db, req.ctx.ip, 'sunucu.guc', `${ad}: başarısız`);
      return reply.code(409).send({ error: err.message });
    }
    audit(db, req.ctx.ip, 'sunucu.guc', deger === null ? `${ad}: sınır kaldırıldı` : `${ad}: ${deger}${hedef === 'cpu' ? ' %' : ' W'}`);
    return olcum();
  });

  app.get('/api/admin/sunucu/modeller', guard, async () => routerlar());

  app.post<{ Body: { kok?: string; model?: string; islem?: string } }>('/api/admin/sunucu/model', guard, async (req, reply) => {
    const { kok, model, islem } = req.body ?? {};
    if (islem !== 'yukle' && islem !== 'bosalt') return reply.code(400).send({ error: 'islem "yukle" ya da "bosalt" olmalı.' });
    if (typeof model !== 'string' || !model) return reply.code(400).send({ error: 'Model adı gerekli.' });
    // Yalnızca bilinen router adreslerine istek atılır (rastgele adrese istek attırılamaz).
    const k = kaynaklar().find((x) => x.kok === kok);
    if (!k) return reply.code(404).send({ error: 'Router bulunamadı.' });
    const yol = islem === 'yukle' ? 'load' : 'unload';
    try {
      const res = await fetch(`${k.kok}/models/${yol}`, {
        method: 'POST',
        headers: headersFor({ api_key: k.apiKey }),
        body: JSON.stringify({ model }),
        signal: AbortSignal.timeout(15_000),
      });
      const text = await res.text().catch(() => '');
      audit(db, req.ctx.ip, `sunucu.model.${islem}`, `${k.ad} ${model}: HTTP ${res.status}`);
      if (!res.ok) return reply.code(502).send({ error: `Router HTTP ${res.status}: ${text.slice(0, 300)}` });
      return { ok: true };
    } catch (err) {
      const e = err as Error;
      if (e.name === 'TimeoutError') {
        audit(db, req.ctx.ip, `sunucu.model.${islem}`, `${k.ad} ${model}: yanıt 15 sn içinde gelmedi`);
        return { ok: true, not: 'Router 15 sn içinde yanıt vermedi; işlem sürüyor olabilir.' };
      }
      return reply.code(502).send({ error: `Router'a ulaşılamadı: ${e.message}` });
    }
  });

  app.post<{ Body: { hedef?: string; ad?: string } }>('/api/admin/sunucu/yeniden-baslat', guard, async (req, reply) => {
    const { hedef, ad } = req.body ?? {};
    const st = readSupervisor(dir);
    if (!st) return reply.code(409).send({ error: 'Denetleyici yok (geliştirme ortamı): yeniden başlatma yapılamaz.' });
    if (!st.calisiyor) return reply.code(409).send({ error: 'Denetleyici çalışmıyor. Sunucuda: yonga-kurulum hizmet-baslat' });
    let line: string;
    if (hedef === 'gateway') line = 'yeniden-baslat';
    else if (hedef === 'motor') {
      if (typeof ad !== 'string' || !st.motorlar.some((m) => m.ad === ad)) return reply.code(404).send({ error: `"${ad ?? ''}" adlı motor yok.` });
      line = `motor-yeniden-baslat ${ad}`;
    } else return reply.code(400).send({ error: 'hedef "gateway" ya da "motor" olmalı.' });
    try {
      writeCommand(dir, line);
    } catch (err) {
      return reply.code(409).send({ error: (err as Error).message });
    }
    audit(db, req.ctx.ip, 'sunucu.yeniden-baslat', hedef === 'gateway' ? 'Gateway' : `motor ${ad}`);
    return { ok: true };
  });

  app.get<{ Querystring: { dosya?: string; satir?: string } }>('/api/admin/sunucu/gunluk', guard, async (req, reply) => {
    const ad = req.query.dosya ?? '';
    const n = Math.min(Math.max(Number(req.query.satir) || 200, 1), 2000);
    if (!listLogs(dir).some((g) => g.ad === ad)) return reply.code(404).send({ error: 'Günlük bulunamadı.' });
    const lines = tailLog(dir, ad, n);
    if (!lines) return reply.code(404).send({ error: 'Günlük bulunamadı.' });
    return { dosya: ad, satirlar: lines };
  });
}
