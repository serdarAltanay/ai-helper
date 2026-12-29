import { randomUUID } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import type { ChatMessage, ChatSource, ChatStreamEvent, Conversation, ConversationSummary, Efor, ProfileId } from '@yonga/protocol';
import type { Deps } from '../deps.ts';
import { nowIso, tx } from '../db.ts';
import { audit } from '../audit.ts';
import { GORSEL_DESTEKSIZ, NoBackendError, type BackendRow, type Upstream } from '../backends.ts';
import { eforBasligi, modelBasligi } from '../profil.ts';
import { extractDelta, readSseData } from '../sse.ts';
import { getSystemPrompt } from '../prompts.ts';
import { BELGE_KURALLARI, belgeBaglami, EkHatasi, ekBilgisi, TUR_GORSEL_SINIRI, type EkRow } from '../ekler.ts';
import type { Sahip } from '../istemci.ts';

interface ConvRow {
  id: string;
  title: string;
  profile_id: ProfileId;
  owner_ip: string;
  created_at: string;
  updated_at: string;
  collections: string;
  efor: string | null;
}

interface MsgRow {
  id: number;
  role: 'user' | 'assistant';
  content: string;
  reasoning: string | null;
  backend: string | null;
  incomplete: number;
  created_at: string;
  sources: string | null;
  istek?: string | null;
}

function parseJson<T>(s: string | null, fallback: T): T {
  if (!s) return fallback;
  try {
    return JSON.parse(s) as T;
  } catch {
    return fallback;
  }
}

/** Modele verilen kaynak talimatı (sistem istemine eklenir). */
const SOURCES_RULES = `Kullanıcı mesajındaki <kaynaklar> bölümü, kurumun doküman koleksiyonlarında bu soru için bulunan parçalardır.
- Yanıtı öncelikle bu parçalara dayandır; kullandığın her bilgiden sonra köşeli parantezle kaynak numarasını yaz: [1], [2].
- Parçalarda olmayan register adı, adres, bit konumu, zamanlama değeri UYDURMA. Gerekli bilgi parçalarda yoksa bunu açıkça söyle ve hangi dokümana/bölüme bakılması gerektiğini belirt.
- Parçalar birbiriyle çelişiyorsa ikisini de belirt.`;

function sourceBlock(sources: ChatSource[]): string {
  return sources
    .map((s) => {
      const pages = s.pageFrom ? `, s. ${s.pageFrom}${s.pageTo && s.pageTo !== s.pageFrom ? `–${s.pageTo}` : ''}` : '';
      return `[${s.n}] ${s.documentName}${pages}${s.heading ? ` — ${s.heading}` : ''}\n${s.text}`;
    })
    .join('\n\n');
}

const CHAT_PROFILES: ProfileId[] = ['sohbet', 'ajan', 'hizli', 'yuksek', 'derin'];
const EFORLAR: Efor[] = ['hizli', 'normal', 'yuksek', 'derin'];

/** Profil + `x-yonga-efor` başlığından sohbetin efor seviyesi. */
function eforOf(profileId: ProfileId, yuksek: boolean): Efor {
  if (profileId === 'hizli') return 'hizli';
  if (profileId === 'derin') return 'derin';
  if (profileId === 'yuksek') return 'yuksek';
  return yuksek ? 'yuksek' : 'normal';
}
const NEW_TITLE = 'Yeni sohbet';

const toSummary = (r: ConvRow): ConversationSummary => ({
  id: r.id,
  title: r.title,
  profileId: r.profile_id,
  efor: EFORLAR.includes(r.efor as Efor) ? (r.efor as Efor) : null,
  createdAt: r.created_at,
  updatedAt: r.updated_at,
});

const toMessage = (r: MsgRow, ekler: EkRow[] = []): ChatMessage => ({
  id: r.id,
  role: r.role,
  content: r.content,
  reasoning: r.reasoning,
  backend: r.backend,
  createdAt: r.created_at,
  incomplete: r.incomplete === 1,
  sources: parseJson<ChatSource[] | null>(r.sources, null),
  ekler: ekler.map(ekBilgisi),
  gorselIstegi: parseJson<ChatMessage['gorselIstegi']>(r.istek ?? null, null),
});

function makeTitle(text: string): string {
  const oneLine = text.replace(/\s+/g, ' ').trim();
  return oneLine.length > 60 ? oneLine.slice(0, 57).trimEnd() + '…' : oneLine || NEW_TITLE;
}

type Parca = { type: 'text'; text: string } | { type: 'image_url'; image_url: { url: string } };
interface ModelMesaji {
  role: 'system' | 'user' | 'assistant';
  content: string | Parca[];
}

/** Mesajın metin kısmının başına ekler (görselli mesajda metin parçasına). */
function basinaEkle(m: ModelMesaji, on: string): void {
  if (typeof m.content === 'string') {
    m.content = `${on}${m.content}`;
    return;
  }
  const t = m.content.find((p): p is { type: 'text'; text: string } => p.type === 'text');
  if (t) t.text = `${on}${t.text}`;
  else m.content.push({ type: 'text', text: on });
}

const metinBoyu = (m: ModelMesaji) =>
  typeof m.content === 'string' ? m.content.length : m.content.reduce((n, p) => n + (p.type === 'text' ? p.text.length : 0), 0);

export { CHAT_PROFILES, makeTitle, NEW_TITLE, type ConvRow };

export function chatRoutes(app: FastifyInstance, deps: Deps): void {
  const { db, registry, rag, ekler, istemciler } = deps;

  /** Var olan koleksiyonlarla sınırlanmış, tekrarsız liste. */
  function cleanCollections(v: unknown): string[] | null {
    if (!Array.isArray(v)) return null;
    const known = new Set(rag.collectionIds());
    return [...new Set(v.filter((x): x is string => typeof x === 'string' && known.has(x)))].slice(0, 20);
  }

  /** Sohbetler istemciye aittir (istemci.ts): her bilgisayar yalnızca kendi sohbetlerini görür, adresi değişse de. */
  function ownConv(id: string, sahip: Sahip): ConvRow | undefined {
    const k = istemciler.kosul(sahip);
    return db.prepare(`SELECT * FROM conversations WHERE id = ? AND ${k.sql}`).get(id, ...k.args) as ConvRow | undefined;
  }

  app.get('/api/profiles', async () =>
    registry
      .profiles()
      .filter((p) => CHAT_PROFILES.includes(p.id))
      .map((p) => ({ id: p.id, label: p.label, description: p.description, available: registry.isProfileAvailable(p.id) })),
  );

  /** Elle seçilebilen modeller (sohbet ve ajan model seçicisi). */
  app.get('/api/modeller', async () => registry.secilebilirModeller());

  app.get('/api/conversations', async (req) => {
    const k = istemciler.kosul(req.ctx.sahip);
    const rows = db.prepare(`SELECT * FROM conversations WHERE ${k.sql} ORDER BY updated_at DESC LIMIT 500`).all(...k.args);
    return (rows as unknown as ConvRow[]).map(toSummary);
  });

  app.post<{ Body: { profileId?: ProfileId } }>('/api/conversations', async (req, reply) => {
    const profileId = req.body?.profileId ?? 'sohbet';
    if (!CHAT_PROFILES.includes(profileId)) return reply.code(400).send({ error: 'Geçersiz profil.' });
    const id = randomUUID();
    const now = nowIso();
    db.prepare('INSERT INTO conversations (id, title, profile_id, owner_ip, istemci_id, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)').run(
      id,
      NEW_TITLE,
      profileId,
      req.ctx.ip,
      req.ctx.sahip.istemciId,
      now,
      now,
    );
    return reply.code(201).send(toSummary(ownConv(id, req.ctx.sahip)!));
  });

  app.get<{ Params: { id: string } }>('/api/conversations/:id', async (req, reply): Promise<Conversation | void> => {
    const conv = ownConv(req.params.id, req.ctx.sahip);
    if (!conv) return reply.code(404).send({ error: 'Sohbet bulunamadı.' });
    const msgs = db.prepare('SELECT * FROM messages WHERE conversation_id = ? ORDER BY id').all(conv.id) as unknown as MsgRow[];
    const ekMap = ekler.sohbetEkleri(conv.id);
    return { ...toSummary(conv), messages: msgs.map((m) => toMessage(m, ekMap.get(m.id))), collections: parseJson<string[]>(conv.collections, []) };
  });

  app.patch<{ Params: { id: string }; Body: { title?: string; profileId?: ProfileId; collections?: string[] } }>('/api/conversations/:id', async (req, reply) => {
    const conv = ownConv(req.params.id, req.ctx.sahip);
    if (!conv) return reply.code(404).send({ error: 'Sohbet bulunamadı.' });
    const title = req.body?.title !== undefined ? makeTitle(req.body.title) : conv.title;
    const profileId = req.body?.profileId ?? conv.profile_id;
    if (!CHAT_PROFILES.includes(profileId)) return reply.code(400).send({ error: 'Geçersiz profil.' });
    const cols = cleanCollections(req.body?.collections);
    db.prepare('UPDATE conversations SET title = ?, profile_id = ?, collections = ? WHERE id = ?').run(
      title,
      profileId,
      cols ? JSON.stringify(cols) : conv.collections,
      conv.id,
    );
    return toSummary(ownConv(conv.id, req.ctx.sahip)!);
  });

  app.delete<{ Params: { id: string } }>('/api/conversations/:id', async (req, reply) => {
    const conv = ownConv(req.params.id, req.ctx.sahip);
    if (!conv) return reply.code(404).send({ error: 'Sohbet bulunamadı.' });
    const shas = ekler.sohbetOzetleri(conv.id);
    db.prepare('DELETE FROM conversations WHERE id = ?').run(conv.id);
    ekler.dosyalariTemizle(shas);
    return { ok: true };
  });

  /**
   * Mesaj silme. Kullanıcı mesajı: soru ve ona verilen yanıt(lar) birlikte silinir (bir sonraki soruya kadar).
   * Asistan mesajı: yalnızca o yanıt.
   */
  app.delete<{ Params: { id: string; mid: string } }>('/api/conversations/:id/messages/:mid', async (req, reply) => {
    const conv = ownConv(req.params.id, req.ctx.sahip);
    if (!conv) return reply.code(404).send({ error: 'Sohbet bulunamadı.' });
    const msg = db.prepare('SELECT id, role FROM messages WHERE id = ? AND conversation_id = ?').get(Number(req.params.mid), conv.id) as
      | { id: number; role: string }
      | undefined;
    if (!msg) return reply.code(404).send({ error: 'Mesaj bulunamadı.' });
    let ids: number[] = [msg.id];
    if (msg.role === 'user') {
      const next = db.prepare("SELECT MIN(id) AS n FROM messages WHERE conversation_id = ? AND id > ? AND role = 'user'").get(conv.id, msg.id) as { n: number | null };
      ids = (
        db
          .prepare(`SELECT id FROM messages WHERE conversation_id = ? AND id >= ?${next.n !== null ? ' AND id < ?' : ''} ORDER BY id`)
          .all(...(next.n !== null ? [conv.id, msg.id, next.n] : [conv.id, msg.id])) as { id: number }[]
      ).map((r) => r.id);
    }
    tx(db, () => {
      ekler.mesajEkleriniSil(ids);
      const st = db.prepare('DELETE FROM messages WHERE id = ?');
      for (const id of ids) st.run(id);
      db.prepare('UPDATE conversations SET updated_at = ? WHERE id = ?').run(nowIso(), conv.id);
    });
    audit(db, req.ctx.ip, 'sohbet.mesaj-sil', `${conv.id.slice(0, 8)}: ${ids.length} mesaj`);
    return { ok: true, silinen: ids };
  });

  /**
   * Mesaj gönder ve yanıtı SSE olarak akıt.
   * Akış: kullanıcı mesajı kaydedilir -> model zincirinden ilk çalışan sunucu seçilir ->
   * parçalar istemciye iletilir -> bitince (veya kesilince) asistan mesajı kaydedilir.
   *
   * yerineGec: düzenleme / yeniden üretme. Verilen kullanıcı mesajı ve ondan sonraki bütün mesajlar silinir, yeni
   * mesaj onların yerine geçer. content verilmezse eski metin, ekler verilmezse eski ekler kullanılır.
   */
  app.post<{
    Params: { id: string };
    Body: { content?: string; profileId?: ProfileId; collections?: string[]; model?: string; ekler?: string[]; yerineGec?: number | null };
  }>('/api/conversations/:id/messages', async (req, reply) => {
    const { ip } = req.ctx;
    const conv = ownConv(req.params.id, req.ctx.sahip);
    if (!conv) return reply.code(404).send({ error: 'Sohbet bulunamadı.' });
    const profileId = req.body?.profileId ?? conv.profile_id;
    if (!CHAT_PROFILES.includes(profileId)) return reply.code(400).send({ error: 'Geçersiz profil.' });
    const collections = cleanCollections(req.body?.collections) ?? parseJson<string[]>(conv.collections, []);
    // Elle model seçimi: önce o sunucu, sonra profilin zinciri (efor ayarları profilden)
    const secim = modelBasligi(req.body?.model);
    let sunucu: BackendRow | null = secim ? registry.secilenSunucu(secim) : null;
    if (secim && !sunucu) return reply.code(400).send({ error: `Seçilen model "${secim}" bulunamadı ya da devre dışı.` });

    // Düzenlenen / yeniden üretilen mesaj
    let eski: MsgRow | undefined;
    const yerineGec = req.body?.yerineGec;
    if (yerineGec !== undefined && yerineGec !== null) {
      eski = db.prepare("SELECT * FROM messages WHERE id = ? AND conversation_id = ? AND role = 'user'").get(Number(yerineGec), conv.id) as unknown as
        | MsgRow
        | undefined;
      if (!eski) return reply.code(404).send({ error: 'Düzenlenecek mesaj bulunamadı (silinmiş olabilir).' });
    }
    const content = (req.body?.content ?? eski?.content ?? '').trim();
    let ekRows: EkRow[];
    try {
      ekRows =
        req.body?.ekler !== undefined
          ? ekler.dogrula(req.body.ekler, req.ctx.sahip, conv.id, new Set(eski ? [eski.id] : []))
          : eski
            ? (ekler.sohbetEkleri(conv.id).get(eski.id) ?? [])
            : [];
    } catch (err) {
      if (err instanceof EkHatasi) return reply.code(err.status).send({ error: err.message });
      throw err;
    }
    if (!content && !ekRows.length) return reply.code(400).send({ error: 'Mesaj boş olamaz.' });

    // Görsel eklendiyse görseli görebilen bir model gerekir.
    const notlar: string[] = [];
    const varsayilan = sunucu ?? registry.candidates(profileId)[0] ?? null;
    if (ekRows.some((e) => e.tur === 'gorsel')) {
      const g = await registry.gorselSunucusu(profileId, sunucu);
      if (!g) {
        return reply.code(400).send({
          error:
            'Görsel işlenemiyor: kurulu sohbet modellerinin hiçbiri görsel girdiyi desteklemiyor (görsel kodlayıcı / mmproj dosyası yok). ' +
            'Görseli metinle tarif edin ya da görsel destekli bir model kurun.',
        });
      }
      if (!varsayilan || g.sunucu.id !== varsayilan.id) {
        notlar.push(`Görsel için görsel destekli model kullanılıyor: ${g.sunucu.etiket || g.sunucu.name}.`);
        sunucu = g.sunucu;
      }
    }
    const hedef = sunucu ?? varsayilan;
    const hedefGorsel = hedef ? await registry.gorsel.get(hedef) : null;

    const yuksek = eforBasligi(req.headers['x-yonga-efor']) === 'yuksek';
    const efor = eforOf(profileId, yuksek);
    const now = nowIso();
    const ilkSoru = (db.prepare("SELECT MIN(id) AS n FROM messages WHERE conversation_id = ? AND role = 'user'").get(conv.id) as { n: number | null }).n;
    // İlk soru düzenlenirse başlık da yenilenir.
    const title = conv.title === NEW_TITLE || (eski && ilkSoru === eski.id) ? makeTitle(content || ekRows[0]?.ad || '') : conv.title;
    const userMsgId = tx(db, () => {
      if (eski) {
        const silinen = (db.prepare('SELECT id FROM messages WHERE conversation_id = ? AND id >= ?').all(conv.id, eski.id) as { id: number }[]).map((r) => r.id);
        ekler.mesajEkleriniSil(silinen, new Set(ekRows.map((e) => e.id)));
        db.prepare('DELETE FROM messages WHERE conversation_id = ? AND id >= ?').run(conv.id, eski.id);
      }
      const id = Number(
        db.prepare('INSERT INTO messages (conversation_id, role, content, created_at) VALUES (?, ?, ?, ?)').run(conv.id, 'user', content, now).lastInsertRowid,
      );
      ekler.bagla(
        ekRows.map((e) => e.id),
        conv.id,
        id,
      );
      db.prepare('UPDATE conversations SET title = ?, profile_id = ?, collections = ?, efor = ?, updated_at = ? WHERE id = ?').run(
        title,
        profileId,
        JSON.stringify(collections),
        efor,
        now,
        conv.id,
      );
      return id;
    });

    // ------------------------------------------------------------ modele gidecek mesajlar
    const rows = db.prepare('SELECT id, role, content FROM messages WHERE conversation_id = ? ORDER BY id').all(conv.id) as {
      id: number;
      role: 'user' | 'assistant';
      content: string;
    }[];
    const ekMap = ekler.sohbetEkleri(conv.id);
    // Görseller: en yeni TUR_GORSEL_SINIRI tanesi modele verilir (model görebiliyorsa ya da bilinmiyorsa).
    const verilecek = new Set<string>();
    if (hedefGorsel !== false) {
      for (const m of [...rows].reverse()) {
        if (m.role !== 'user') continue;
        for (const e of [...(ekMap.get(m.id) ?? [])].reverse()) {
          if (e.tur === 'gorsel' && verilecek.size < TUR_GORSEL_SINIRI) verilecek.add(e.id);
        }
      }
    }
    const history: ModelMesaji[] = [];
    const belgeler: EkRow[] = [];
    for (const m of rows) {
      const ekl = ekMap.get(m.id) ?? [];
      if (m.role === 'assistant') {
        const uretilen = ekl.filter((e) => e.uretilen === 1);
        if (!m.content && !uretilen.length) continue;
        const not = uretilen.length ? `[Bu yanıtta görsel üretildi: ${uretilen.map((e) => e.ad).join(', ')}]\n` : '';
        history.push({ role: 'assistant', content: `${not}${m.content}` });
        continue;
      }
      const gorseller = ekl.filter((e) => e.tur === 'gorsel');
      const belgeEk = ekl.filter((e) => e.tur === 'belge');
      belgeler.push(...belgeEk);
      const satirlar: string[] = [];
      for (const b of belgeEk) satirlar.push(`[Ek belge: "${b.ad}"${b.sayfa ? `, ${b.sayfa} sayfa` : ''} — içeriği <belge> bölümünde]`);
      for (const g of gorseller) {
        if (!verilecek.has(g.id)) satirlar.push(`[Ek görsel: "${g.ad}"${hedefGorsel === false ? ' — bu model görselleri göremiyor' : ' — eski görsel, modele yeniden verilmedi'}]`);
      }
      const resimler: Parca[] = [];
      for (const g of gorseller) {
        if (!verilecek.has(g.id)) continue;
        try {
          resimler.push({ type: 'image_url', image_url: { url: `data:${g.mime};base64,${ekler.veri(g).toString('base64')}` } });
        } catch {
          satirlar.push(`[Ek görsel: "${g.ad}" — dosyası bulunamadı]`);
        }
      }
      const varsayilanMetin = gorseller.length ? 'Ekteki görseli incele.' : 'Ekteki belgeyi incele.';
      const metin = `${satirlar.length ? `${satirlar.join('\n')}\n\n` : ''}${m.content || varsayilanMetin}`;
      history.push({ role: 'user', content: resimler.length ? [...resimler, { type: 'text', text: metin }] : metin });
    }

    // Kaynaklar: seçili koleksiyonlarda ara, bulunan parçaları yalnızca bu turun mesajına ekle (geçmişe yazılmaz).
    let sources: ChatSource[] | null = null;
    let sourceNote: string | null = null;
    let system = getSystemPrompt(db);
    const userTexts = rows.filter((m) => m.role === 'user').map((m) => m.content);
    const prevUser = userTexts.slice(-2, -1)[0];
    // Kısa takip sorularında ("peki adresi?") konu önceki sorudadır.
    const query = content.length < 60 && prevUser ? `${prevUser.slice(0, 400)}\n${content}` : content;
    if (collections.length && query.trim()) {
      try {
        const res = await rag.search({ query, collections, k: 6 });
        sources = res.hits.map((h, i) => ({
          n: i + 1,
          collectionId: h.collectionId,
          documentId: h.documentId,
          documentName: h.documentName,
          heading: h.heading,
          pageFrom: h.pageFrom,
          pageTo: h.pageTo,
          text: h.text,
        }));
        sourceNote = res.notes.length ? res.notes.join(' ') : null;
      } catch (err) {
        sources = [];
        sourceNote = `Doküman araması yapılamadı: ${(err as Error).message}`;
      }
      system += `\n\n${SOURCES_RULES}`;
      const last = history[history.length - 1];
      if (last?.role === 'user') {
        basinaEkle(
          last,
          sources.length
            ? `<kaynaklar>\n${sourceBlock(sources)}\n</kaynaklar>\n\n`
            : `<kaynaklar>\nSeçili koleksiyonlarda (${collections.join(', ')}) bu soruyla ilgili parça bulunamadı.\n</kaynaklar>\n\n`,
        );
      }
    }

    // Sohbete eklenen belgeler: bağlama sığanlar tam, sığmayanlar soruyla ilgili bölümleriyle (sistem iletisinde).
    if (belgeler.length) {
      const baglam = (hedef ? await registry.sunucuBaglami(hedef) : null) ?? 16384;
      const gecmis = history.reduce((n, m) => n + metinBoyu(m), 0) + system.length;
      const butce = Math.max(6000, Math.floor((baglam * 0.75 - 2048) * 2.8) - gecmis);
      const bb = belgeBaglami(
        belgeler.map((b) => ({ ad: b.ad, sayfa: b.sayfa, parcalar: ekler.parcalar(b) })),
        query || content,
        butce,
      );
      system += `\n\n${BELGE_KURALLARI}\n\n${bb.metin}`;
      for (const k of bb.kisaltilan) {
        notlar.push(`"${k.ad}" modelin bağlamına sığmayacak kadar uzun; soruyla ilgili ${k.verilen}/${k.toplam} bölümü verildi.`);
      }
    }
    const messages: ModelMesaji[] = [{ role: 'system', content: system }, ...history];

    // İstemci bağlantıyı keserse model isteği de iptal edilir.
    const ac = new AbortController();
    reply.raw.on('close', () => {
      if (!reply.raw.writableFinished) ac.abort(new Error('istemci ayrıldı'));
    });

    // Akış başlığı ilk olayla yazılır: kuyrukta beklenirse "bekliyor" olayı yanıt başlamadan gider.
    const raw = reply.raw;
    let acik = false;
    const send = (ev: ChatStreamEvent) => {
      if (!acik) {
        acik = true;
        reply.hijack();
        raw.writeHead(200, {
          'content-type': 'text/event-stream; charset=utf-8',
          'cache-control': 'no-cache, no-transform',
          connection: 'keep-alive',
          'x-accel-buffering': 'no',
        });
      }
      if (!raw.writableEnded) raw.write(`data: ${JSON.stringify(ev)}\n\n`);
    };
    /** Akış açıldıysa hatayı olay olarak yazıp kapatır; açılmadıysa HTTP hatası döner. */
    const fail = (code: number, message: string) => {
      if (!acik) return reply.code(code).send({ error: message, userMessageId: userMsgId });
      send({ type: 'error', message });
      raw.end();
      return undefined;
    };

    let upstream: Upstream;
    try {
      upstream = await registry.open(profileId, '/chat/completions', { messages, stream: true }, ac.signal, {
        yuksek,
        ...(sunucu ? { sunucu } : {}),
        bekliyor: (message, kuyruk) => send({ type: 'bekliyor', message, kuyruk }),
        kim: { tur: 'sohbet', istemciId: req.ctx.sahip.istemciId, ip: req.ctx.ip, ad: req.ctx.sahip.ad },
      });
    } catch (err) {
      if (ac.signal.aborted) {
        // Kuyrukta beklerken sekme kapandı: yanıt verilecek kimse yok.
        if (!acik) reply.hijack();
        raw.destroy();
        return;
      }
      let msg = err instanceof NoBackendError ? err.message : `Model sunucusuna ulaşılamadı: ${(err as Error).message}`;
      const yetenek = err instanceof NoBackendError && err.attempts.some((a) => GORSEL_DESTEKSIZ.test(a));
      if (yetenek) msg = 'Model görseli işleyemedi: seçilen model görsel girdiyi desteklemiyor (mmproj yok). Görsel destekli bir model seçin.';
      audit(db, ip, 'sohbet.hata', `${profileId}: ${msg}`);
      return fail(yetenek ? 400 : 503, msg);
    }
    const { backend, response, release, waitedMs } = upstream;
    if (!response.ok || !response.body) {
      const text = (await response.text().catch(() => '')).slice(0, 500);
      release();
      if (GORSEL_DESTEKSIZ.test(text)) return fail(400, `Model (${backend.name}) görseli işleyemedi: görsel girdi desteği yok.`);
      return fail(502, `Model sunucusu (${backend.name}) hata döndürdü: HTTP ${response.status} ${text}`);
    }

    send({ type: 'start', userMessageId: userMsgId, backend: backend.name });
    for (const n of notlar) send({ type: 'not', message: n });
    if (sources) send({ type: 'sources', sources, note: sourceNote });

    let text = '';
    let reasoning = '';
    let failure: string | null = null;
    try {
      for await (const chunk of readSseData(response.body)) {
        const d = extractDelta(chunk);
        if (d.error) {
          failure = d.error;
          break;
        }
        if (d.reasoning) {
          reasoning += d.reasoning;
          send({ type: 'reasoning', text: d.reasoning });
        }
        if (d.text) {
          text += d.text;
          send({ type: 'delta', text: d.text });
        }
      }
    } catch (err) {
      failure = ac.signal.aborted ? 'istemci ayrıldı' : `Akış kesildi: ${(err as Error).message}`;
    } finally {
      release();
    }

    const incomplete = failure !== null;
    const assistantId = Number(
      db
        .prepare(
          'INSERT INTO messages (conversation_id, role, content, reasoning, backend, incomplete, created_at, sources) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
        )
        .run(conv.id, 'assistant', text, reasoning || null, backend.name, incomplete ? 1 : 0, nowIso(), sources ? JSON.stringify(sources) : null)
        .lastInsertRowid,
    );
    db.prepare('UPDATE conversations SET updated_at = ? WHERE id = ?').run(nowIso(), conv.id);
    const ekNotu = ekRows.length ? ` (${ekRows.filter((e) => e.tur === 'gorsel').length} görsel, ${ekRows.filter((e) => e.tur === 'belge').length} belge)` : '';
    audit(
      db,
      ip,
      'sohbet',
      `${conv.id.slice(0, 8)} ${profileId}${efor === 'yuksek' ? ' (efor yüksek)' : ''}${eski ? ' (düzenleme)' : ''}${ekNotu} → ${backend.name}${waitedMs > 1000 ? ` (kuyrukta ${Math.round(waitedMs / 1000)} sn)` : ''}${incomplete ? ` (yarım: ${failure})` : ''}`,
    );

    if (failure && !ac.signal.aborted) send({ type: 'error', message: failure });
    send({ type: 'done', messageId: assistantId, title });
    raw.end();
  });
}
