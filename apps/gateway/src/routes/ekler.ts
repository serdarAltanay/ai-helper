// Sohbet ekleri ve dosya dönüştürme:
//   POST   /api/ekler?ad=<dosya adı>   ham gövde (application/octet-stream) → EkBilgisi (görsel ya da okunmuş belge)
//   GET    /api/ekler/:id              dosyanın kendisi (görsel satır içi, belge indirme olarak)
//   GET    /api/ekler/:id/metin        belgeden okunan metin (modelin gördüğü biçim)
//   DELETE /api/ekler/:id              gönderilmemiş eki siler
//   POST   /api/donustur               sohbet yanıtındaki Markdown/CSV'yi Word (.docx) ya da Excel (.xlsx) dosyasına çevirir
import type { FastifyInstance, FastifyReply } from 'fastify';
import { csvSatirlari, markdownTablolari, markdownToDocx, writeXlsx } from '@yonga/documents';
import type { Deps } from '../deps.ts';
import { audit } from '../audit.ts';
import { EK_SINIRI, EkHatasi, ekBilgisi } from '../ekler.ts';

/** Tarayıcıda çalışabilecek türler indirme olarak ve düz metin/ikili tür olarak verilir (aynı kökende betik çalışmasın). */
const GUVENLI_GORSEL = new Set(['image/png', 'image/jpeg', 'image/gif', 'image/bmp']);

function dosyaAdiBasligi(ad: string, ek: 'inline' | 'attachment'): string {
  const ascii = ad.replace(/[^\x20-\x7e]/g, '_').replace(/["\\]/g, '_');
  return `${ek}; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(ad)}`;
}

function hata(reply: FastifyReply, err: unknown) {
  if (err instanceof EkHatasi) return reply.code(err.status).send({ error: err.message });
  throw err;
}

export function eklerRoutes(app: FastifyInstance, deps: Deps): void {
  const { db, ekler, istemciler } = deps;

  app.post<{ Querystring: { ad?: string; sohbet?: string }; Body: Buffer }>('/api/ekler', { bodyLimit: EK_SINIRI }, async (req, reply) => {
    if (!Buffer.isBuffer(req.body)) return reply.code(415).send({ error: 'Dosya içeriği application/octet-stream olarak gönderilmeli.' });
    const k = istemciler.kosul(req.ctx.sahip);
    const conv = req.query.sohbet
      ? (db.prepare(`SELECT id FROM conversations WHERE id = ? AND ${k.sql}`).get(req.query.sohbet, ...k.args) as { id: string } | undefined)
      : undefined;
    if (req.query.sohbet && !conv) return reply.code(404).send({ error: 'Sohbet bulunamadı.' });
    try {
      const ek = await ekler.yukle(req.ctx.sahip, req.query.ad ?? '', req.body, { conversationId: conv?.id ?? null });
      audit(db, req.ctx.ip, 'sohbet.ek', `${ek.tur}: ${ek.ad} (${ek.boyut} B${ek.sayfa ? `, ${ek.sayfa} sayfa` : ''})`);
      return reply.code(201).send(ek);
    } catch (err) {
      return hata(reply, err);
    }
  });

  app.get<{ Params: { id: string }; Querystring: { indir?: string } }>('/api/ekler/:id', async (req, reply) => {
    const r = ekler.sahipli(req.params.id, req.ctx.sahip);
    if (!r) return reply.code(404).send({ error: 'Ek bulunamadı.' });
    let veri: Buffer;
    try {
      veri = ekler.veri(r);
    } catch {
      return reply.code(410).send({ error: 'Ekin dosyası artık yok.' });
    }
    const gorsel = GUVENLI_GORSEL.has(r.mime);
    return reply
      .header('content-type', gorsel ? r.mime : 'application/octet-stream')
      .header('content-disposition', dosyaAdiBasligi(r.ad, gorsel && req.query.indir === undefined ? 'inline' : 'attachment'))
      .header('x-content-type-options', 'nosniff')
      .header('content-security-policy', "default-src 'none'; sandbox")
      .header('cache-control', 'private, max-age=86400')
      .send(veri);
  });

  app.get<{ Params: { id: string } }>('/api/ekler/:id/metin', async (req, reply) => {
    const r = ekler.sahipli(req.params.id, req.ctx.sahip);
    if (!r) return reply.code(404).send({ error: 'Ek bulunamadı.' });
    if (r.tur !== 'belge') return reply.code(400).send({ error: 'Görselin metni yok.' });
    const metin = ekler.metin(r);
    return { ek: ekBilgisi(r), metin: metin.length > 2_000_000 ? `${metin.slice(0, 2_000_000)}\n\n[… kısaltıldı]` : metin };
  });

  app.delete<{ Params: { id: string } }>('/api/ekler/:id', async (req, reply) => {
    const r = ekler.sahipli(req.params.id, req.ctx.sahip);
    if (!r) return reply.code(404).send({ error: 'Ek bulunamadı.' });
    if (r.message_id !== null) return reply.code(409).send({ error: 'Gönderilmiş mesajın eki silinemez; mesajı silin.' });
    ekler.satirlariSil([r]);
    return { ok: true };
  });

  app.post<{ Body: { bicim?: string; icerik?: string; ad?: string; kaynak?: string } }>('/api/donustur', { bodyLimit: 16 * 1024 * 1024 }, async (req, reply) => {
    const icerik = typeof req.body?.icerik === 'string' ? req.body.icerik : '';
    if (!icerik.trim()) return reply.code(400).send({ error: 'İçerik boş.' });
    const ad = (req.body?.ad ?? 'yonga').replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_').trim().slice(0, 80) || 'yonga';
    if (req.body?.bicim === 'docx') {
      const buf = markdownToDocx(icerik, { title: ad, author: 'Yonga' });
      return reply
        .header('content-type', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document')
        .header('content-disposition', dosyaAdiBasligi(`${ad}.docx`, 'attachment'))
        .send(buf);
    }
    if (req.body?.bicim === 'xlsx') {
      // Kaynak: csv/tsv kod bloğu ya da Markdown metnindeki tablolar
      const sayfalar =
        req.body.kaynak === 'csv' || req.body.kaynak === 'tsv'
          ? [{ name: ad, rows: csvSatirlari(icerik, req.body.kaynak === 'tsv' ? '\t' : undefined) }]
          : markdownTablolari(icerik).map((rows, i) => ({ name: `Tablo ${i + 1}`, rows }));
      if (!sayfalar.length || sayfalar.every((s) => !s.rows.length)) return reply.code(400).send({ error: 'Metinde tablo bulunamadı.' });
      const buf = writeXlsx(sayfalar);
      return reply
        .header('content-type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')
        .header('content-disposition', dosyaAdiBasligi(`${ad}.xlsx`, 'attachment'))
        .send(buf);
    }
    return reply.code(400).send({ error: 'bicim: docx ya da xlsx olmalı.' });
  });
}
