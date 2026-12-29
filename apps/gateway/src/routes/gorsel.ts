// Sohbette görsel üretimi:
//   GET  /api/gorsel-uretim                    kullanılabilir mi, boyutlar, model
//   POST /api/conversations/:id/gorsel          GorselIstegi → SSE: start, gorsel-ilerleme…, gorsel, done
// Tarif dil modeliyle ayrıntılı (İngilizce) görsel istemine çevrilir (iyilestir: false değilse ve dil modeli varsa),
// sonra görsel üretilir; sonuç asistan mesajının eki olarak saklanır.
import type { FastifyInstance } from 'fastify';
import type { ChatStreamEvent, GorselIstegi, ProfileId } from '@yonga/protocol';
import type { Deps } from '../deps.ts';
import { nowIso, tx } from '../db.ts';
import { audit } from '../audit.ts';
import { modelBasligi } from '../profil.ts';
import { BOYUTLAR, GorselHatasi } from '../gorsel-uretim.ts';
import { makeTitle, NEW_TITLE, type ConvRow } from './chat.ts';
import type { BackendRegistry, BackendRow } from '../backends.ts';
import type { IstekKimligi } from '../kuyruk.ts';

const ISTEM_SISTEMI = `You write prompts for a text-to-image model (Z-Image). Turn the user's request (any language, often Turkish) into ONE detailed English prompt.
- Describe subject, composition, setting, lighting, colors, style and camera/medium in natural sentences (60–120 words).
- If the image must contain written text (a sign, label, title), keep that text exactly as given, in its original language, inside double quotes.
- For diagrams, schematics, UI mockups or technical drawings, describe a clean, legible, flat style.
- Output ONLY the prompt. No preface, no quotes around the whole prompt, no lists, no Markdown.`;

/** Tarifi görsel istemine çevirir; dil modeli yoksa ya da hata verirse null (tarif olduğu gibi kullanılır). */
async function istemIyilestir(registry: BackendRegistry, tarif: string, signal: AbortSignal, sunucu: BackendRow | null, kim: IstekKimligi): Promise<string | null> {
  const profil: ProfileId | null = (['hizli', 'sohbet'] as const).find((p) => registry.isProfileAvailable(p)) ?? null;
  if (!profil) return null;
  try {
    const up = await registry.open(
      profil,
      '/chat/completions',
      {
        messages: [
          { role: 'system', content: ISTEM_SISTEMI },
          { role: 'user', content: tarif },
        ],
        stream: false,
        max_tokens: 600,
        temperature: 0.7,
        chat_template_kwargs: { enable_thinking: false },
      },
      AbortSignal.any([signal, AbortSignal.timeout(120_000)]),
      { ...(sunucu ? { sunucu } : {}), kim },
    );
    try {
      if (!up.response.ok) return null;
      const j = (await up.response.json()) as { choices?: { message?: { content?: string } }[] };
      let t = (j.choices?.[0]?.message?.content ?? '').replace(/<think>[\s\S]*?<\/think>/g, '').trim();
      t = t.replace(/^["'“]|["'”]$/g, '').replace(/^prompt:\s*/i, '').trim();
      return t.length >= 10 ? t.slice(0, 2000) : null;
    } finally {
      up.release();
    }
  } catch {
    return null;
  }
}

export function gorselRoutes(app: FastifyInstance, deps: Deps): void {
  const { db, registry, ekler, gorsel, istemciler } = deps;

  app.get('/api/gorsel-uretim', async () => gorsel.durum());

  app.post<{ Params: { id: string }; Body: GorselIstegi & { yerineGec?: number | null } }>('/api/conversations/:id/gorsel', async (req, reply) => {
    const { ip } = req.ctx;
    const k = istemciler.kosul(req.ctx.sahip);
    const conv = db.prepare(`SELECT * FROM conversations WHERE id = ? AND ${k.sql}`).get(req.params.id, ...k.args) as ConvRow | undefined;
    if (!conv) return reply.code(404).send({ error: 'Sohbet bulunamadı.' });
    const durum = gorsel.durum();
    if (!durum.kullanilabilir) return reply.code(503).send({ error: durum.neden ?? 'Görsel üretimi kullanılamıyor.' });

    let eski: { id: number; content: string; istek: string | null } | undefined;
    if (req.body?.yerineGec !== undefined && req.body?.yerineGec !== null) {
      eski = db.prepare("SELECT id, content, istek FROM messages WHERE id = ? AND conversation_id = ? AND role = 'user'").get(Number(req.body.yerineGec), conv.id) as
        | { id: number; content: string; istek: string | null }
        | undefined;
      if (!eski) return reply.code(404).send({ error: 'Yeniden üretilecek istek bulunamadı.' });
    }
    const eskiAyar = (() => {
      try {
        return eski?.istek ? (JSON.parse(eski.istek) as Omit<GorselIstegi, 'istem'>) : null;
      } catch {
        return null;
      }
    })();
    const istem = (req.body?.istem ?? eski?.content ?? '').trim();
    if (!istem) return reply.code(400).send({ error: 'Görsel tarifi boş olamaz.' });
    if (istem.length > 4000) return reply.code(400).send({ error: 'Tarif çok uzun (en çok 4000 karakter).' });
    const boyutAdi = req.body?.boyut ?? eskiAyar?.boyut ?? 'kare';
    const boyut = BOYUTLAR.find((b) => b.ad === boyutAdi);
    if (!boyut) return reply.code(400).send({ error: `Bilinmeyen boyut: ${boyutAdi} (${BOYUTLAR.map((b) => b.ad).join(', ')}).` });
    const adim = req.body?.adim ?? eskiAyar?.adim;
    if (adim !== undefined && (!Number.isInteger(adim) || adim < 1 || adim > 50)) return reply.code(400).send({ error: 'adim 1–50 olmalı.' });
    const tohum = req.body?.tohum ?? undefined;
    if (tohum !== undefined && (!Number.isInteger(tohum) || tohum < 0)) return reply.code(400).send({ error: 'tohum sıfır ya da pozitif tam sayı olmalı.' });
    const iyilestir = req.body?.iyilestir ?? eskiAyar?.iyilestir ?? true;
    const secim = modelBasligi(req.body?.model);
    const sunucu = secim ? registry.secilenSunucu(secim) : null;
    const ayar: Omit<GorselIstegi, 'istem'> = { boyut: boyut.ad, ...(adim !== undefined ? { adim } : {}), iyilestir, ...(tohum !== undefined ? { tohum } : {}) };

    const now = nowIso();
    const ilkSoru = (db.prepare("SELECT MIN(id) AS n FROM messages WHERE conversation_id = ? AND role = 'user'").get(conv.id) as { n: number | null }).n;
    const title = conv.title === NEW_TITLE || (eski && ilkSoru === eski.id) ? makeTitle(istem) : conv.title;
    const userMsgId = tx(db, () => {
      if (eski) {
        const silinen = (db.prepare('SELECT id FROM messages WHERE conversation_id = ? AND id >= ?').all(conv.id, eski.id) as { id: number }[]).map((r) => r.id);
        ekler.mesajEkleriniSil(silinen);
        db.prepare('DELETE FROM messages WHERE conversation_id = ? AND id >= ?').run(conv.id, eski.id);
      }
      const id = Number(
        db
          .prepare('INSERT INTO messages (conversation_id, role, content, created_at, istek) VALUES (?, ?, ?, ?, ?)')
          .run(conv.id, 'user', istem, now, JSON.stringify(ayar)).lastInsertRowid,
      );
      db.prepare('UPDATE conversations SET title = ?, updated_at = ? WHERE id = ?').run(title, now, conv.id);
      return id;
    });

    const ac = new AbortController();
    reply.raw.on('close', () => {
      if (!reply.raw.writableFinished) ac.abort(new Error('istemci ayrıldı'));
    });
    reply.hijack();
    const raw = reply.raw;
    raw.writeHead(200, {
      'content-type': 'text/event-stream; charset=utf-8',
      'cache-control': 'no-cache, no-transform',
      connection: 'keep-alive',
      'x-accel-buffering': 'no',
    });
    const send = (ev: ChatStreamEvent) => {
      if (!raw.writableEnded) raw.write(`data: ${JSON.stringify(ev)}\n\n`);
    };
    send({ type: 'start', userMessageId: userMsgId, backend: durum.model ?? 'görsel' });

    const kim: IstekKimligi = { tur: 'gorsel', istemciId: req.ctx.sahip.istemciId, ip: req.ctx.ip, ad: req.ctx.sahip.ad };
    let modelIstemi = istem;
    let icerik: string;
    let ekId: string | null = null;
    let hata: string | null = null;
    try {
      if (iyilestir) {
        send({ type: 'gorsel-ilerleme', asama: 'istem', mesaj: 'Tarif görsel istemine çevriliyor…', adim: null, toplam: null });
        const iyi = await istemIyilestir(registry, istem, ac.signal, sunucu, kim);
        if (iyi) modelIstemi = iyi;
      }
      const sonuc = await gorsel.uret({ istem: modelIstemi, genislik: boyut.genislik, yukseklik: boyut.yukseklik, adim, tohum, kim }, ac.signal, (i) =>
        send({ type: 'gorsel-ilerleme', ...i }),
      );
      const ek = await ekler.yukle(req.ctx.sahip, `gorsel-${new Date().toISOString().slice(0, 19).replace(/[-:T]/g, '')}-${sonuc.tohum}.png`, sonuc.png, {
        uretilen: true,
        conversationId: conv.id,
      });
      ekId = ek.id;
      icerik =
        `Görsel oluşturuldu — ${boyut.genislik}×${boyut.yukseklik}, ${sonuc.adim} adım, tohum ${sonuc.tohum}, ${Math.round(sonuc.sureMs / 1000)} sn (${durum.model}).` +
        (modelIstemi !== istem ? `\n\n**Kullanılan istem:** ${modelIstemi}` : '');
      send({ type: 'gorsel', ek, istem: modelIstemi, metin: icerik });
    } catch (err) {
      hata = ac.signal.aborted ? 'istemci ayrıldı' : err instanceof GorselHatasi ? err.message : `Görsel üretilemedi: ${(err as Error).message}`;
      icerik = '';
    }

    const assistantId = tx(db, () => {
      const id = Number(
        db
          .prepare('INSERT INTO messages (conversation_id, role, content, backend, incomplete, created_at) VALUES (?, ?, ?, ?, ?, ?)')
          .run(conv.id, 'assistant', icerik, durum.model ?? 'görsel', hata ? 1 : 0, nowIso()).lastInsertRowid,
      );
      if (ekId) ekler.bagla([ekId], conv.id, id);
      db.prepare('UPDATE conversations SET updated_at = ? WHERE id = ?').run(nowIso(), conv.id);
      return id;
    });
    audit(db, ip, 'gorsel.uret', `${conv.id.slice(0, 8)} ${boyut.ad}${hata ? ` (hata: ${hata})` : ''}: ${istem.slice(0, 120)}`);
    if (hata && !ac.signal.aborted) send({ type: 'error', message: hata });
    send({ type: 'done', messageId: assistantId, title });
    raw.end();
  });
}
