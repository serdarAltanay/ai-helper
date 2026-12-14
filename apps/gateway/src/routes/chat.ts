import { randomUUID } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import type { ChatMessage, ChatSource, ChatStreamEvent, Conversation, ConversationSummary, Efor, ProfileId } from '@yonga/protocol';
import type { Deps } from '../deps.ts';
import { nowIso } from '../db.ts';
import { audit } from '../audit.ts';
import { NoBackendError, type Upstream } from '../backends.ts';
import { eforBasligi, modelBasligi } from '../profil.ts';
import { extractDelta, readSseData } from '../sse.ts';
import { getSystemPrompt } from '../prompts.ts';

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

const toMessage = (r: MsgRow): ChatMessage => ({
  id: r.id,
  role: r.role,
  content: r.content,
  reasoning: r.reasoning,
  backend: r.backend,
  createdAt: r.created_at,
  incomplete: r.incomplete === 1,
  sources: parseJson<ChatSource[] | null>(r.sources, null),
});

function makeTitle(text: string): string {
  const oneLine = text.replace(/\s+/g, ' ').trim();
  return oneLine.length > 60 ? oneLine.slice(0, 57).trimEnd() + '…' : oneLine || NEW_TITLE;
}

export function chatRoutes(app: FastifyInstance, deps: Deps): void {
  const { db, registry, rag } = deps;

  /** Var olan koleksiyonlarla sınırlanmış, tekrarsız liste. */
  function cleanCollections(v: unknown): string[] | null {
    if (!Array.isArray(v)) return null;
    const known = new Set(rag.collectionIds());
    return [...new Set(v.filter((x): x is string => typeof x === 'string' && known.has(x)))].slice(0, 20);
  }

  /** Sohbetler IP'ye aittir: her bilgisayar yalnızca kendi sohbetlerini görür. */
  function ownConv(id: string, ip: string): ConvRow | undefined {
    return db.prepare('SELECT * FROM conversations WHERE id = ? AND owner_ip = ?').get(id, ip) as ConvRow | undefined;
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
    const rows = db.prepare('SELECT * FROM conversations WHERE owner_ip = ? ORDER BY updated_at DESC LIMIT 500').all(req.ctx.ip);
    return (rows as unknown as ConvRow[]).map(toSummary);
  });

  app.post<{ Body: { profileId?: ProfileId } }>('/api/conversations', async (req, reply) => {
    const profileId = req.body?.profileId ?? 'sohbet';
    if (!CHAT_PROFILES.includes(profileId)) return reply.code(400).send({ error: 'Geçersiz profil.' });
    const id = randomUUID();
    const now = nowIso();
    db.prepare('INSERT INTO conversations (id, title, profile_id, owner_ip, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)').run(
      id,
      NEW_TITLE,
      profileId,
      req.ctx.ip,
      now,
      now,
    );
    return reply.code(201).send(toSummary(ownConv(id, req.ctx.ip)!));
  });

  app.get<{ Params: { id: string } }>('/api/conversations/:id', async (req, reply): Promise<Conversation | void> => {
    const conv = ownConv(req.params.id, req.ctx.ip);
    if (!conv) return reply.code(404).send({ error: 'Sohbet bulunamadı.' });
    const msgs = db.prepare('SELECT * FROM messages WHERE conversation_id = ? ORDER BY id').all(conv.id) as unknown as MsgRow[];
    return { ...toSummary(conv), messages: msgs.map(toMessage), collections: parseJson<string[]>(conv.collections, []) };
  });

  app.patch<{ Params: { id: string }; Body: { title?: string; profileId?: ProfileId; collections?: string[] } }>('/api/conversations/:id', async (req, reply) => {
    const conv = ownConv(req.params.id, req.ctx.ip);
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
    return toSummary(ownConv(conv.id, req.ctx.ip)!);
  });

  app.delete<{ Params: { id: string } }>('/api/conversations/:id', async (req, reply) => {
    const conv = ownConv(req.params.id, req.ctx.ip);
    if (!conv) return reply.code(404).send({ error: 'Sohbet bulunamadı.' });
    db.prepare('DELETE FROM conversations WHERE id = ?').run(conv.id);
    return { ok: true };
  });

  /**
   * Mesaj gönder ve yanıtı SSE olarak akıt.
   * Akış: kullanıcı mesajı kaydedilir -> model zincirinden ilk çalışan sunucu seçilir ->
   * parçalar istemciye iletilir -> bitince (veya kesilince) asistan mesajı kaydedilir.
   */
  app.post<{ Params: { id: string }; Body: { content?: string; profileId?: ProfileId; collections?: string[]; model?: string } }>(
    '/api/conversations/:id/messages',
    async (req, reply) => {
      const { ip } = req.ctx;
      const conv = ownConv(req.params.id, ip);
      if (!conv) return reply.code(404).send({ error: 'Sohbet bulunamadı.' });
      const content = (req.body?.content ?? '').trim();
      if (!content) return reply.code(400).send({ error: 'Mesaj boş olamaz.' });
      const profileId = req.body?.profileId ?? conv.profile_id;
      if (!CHAT_PROFILES.includes(profileId)) return reply.code(400).send({ error: 'Geçersiz profil.' });
      const collections = cleanCollections(req.body?.collections) ?? parseJson<string[]>(conv.collections, []);
      // Elle model seçimi: önce o sunucu, sonra profilin zinciri (efor ayarları profilden)
      const secim = modelBasligi(req.body?.model);
      const sunucu = secim ? registry.secilenSunucu(secim) : null;
      if (secim && !sunucu) return reply.code(400).send({ error: `Seçilen model "${secim}" bulunamadı ya da devre dışı.` });

      const yuksek = eforBasligi(req.headers['x-yonga-efor']) === 'yuksek';
      const efor = eforOf(profileId, yuksek);
      const now = nowIso();
      const userMsgId = Number(
        db.prepare('INSERT INTO messages (conversation_id, role, content, created_at) VALUES (?, ?, ?, ?)').run(conv.id, 'user', content, now)
          .lastInsertRowid,
      );
      const title = conv.title === NEW_TITLE ? makeTitle(content) : conv.title;
      db.prepare('UPDATE conversations SET title = ?, profile_id = ?, collections = ?, efor = ?, updated_at = ? WHERE id = ?').run(
        title,
        profileId,
        JSON.stringify(collections),
        efor,
        now,
        conv.id,
      );

      const history = db
        .prepare('SELECT role, content FROM messages WHERE conversation_id = ? AND (role = ? OR content <> ?) ORDER BY id')
        .all(conv.id, 'user', '') as { role: string; content: string }[];

      // Kaynaklar: seçili koleksiyonlarda ara, bulunan parçaları yalnızca bu turun mesajına ekle (geçmişe yazılmaz).
      let sources: ChatSource[] | null = null;
      let sourceNote: string | null = null;
      let system = getSystemPrompt(db);
      if (collections.length) {
        const prevUser = history.filter((m) => m.role === 'user').slice(-2, -1)[0]?.content;
        // Kısa takip sorularında ("peki adresi?") konu önceki sorudadır.
        const query = content.length < 60 && prevUser ? `${prevUser.slice(0, 400)}\n${content}` : content;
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
          last.content = sources.length
            ? `<kaynaklar>\n${sourceBlock(sources)}\n</kaynaklar>\n\n${last.content}`
            : `<kaynaklar>\nSeçili koleksiyonlarda (${collections.join(', ')}) bu soruyla ilgili parça bulunamadı.\n</kaynaklar>\n\n${last.content}`;
        }
      }
      const messages = [{ role: 'system', content: system }, ...history];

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
        if (!acik) return reply.code(code).send({ error: message });
        send({ type: 'error', message });
        raw.end();
        return undefined;
      };

      let upstream: Upstream;
      try {
        upstream = await registry.open(profileId, '/chat/completions', { messages, stream: true }, ac.signal, {
          yuksek,
          ...(sunucu ? { sunucu } : {}),
          bekliyor: (message) => send({ type: 'bekliyor', message }),
        });
      } catch (err) {
        if (ac.signal.aborted) {
          // Kuyrukta beklerken sekme kapandı: yanıt verilecek kimse yok.
          if (!acik) reply.hijack();
          raw.destroy();
          return;
        }
        const msg = err instanceof NoBackendError ? err.message : `Model sunucusuna ulaşılamadı: ${(err as Error).message}`;
        audit(db, ip, 'sohbet.hata', `${profileId}: ${msg}`);
        return fail(503, msg);
      }
      const { backend, response, release, waitedMs } = upstream;
      if (!response.ok || !response.body) {
        const text = (await response.text().catch(() => '')).slice(0, 500);
        release();
        return fail(502, `Model sunucusu (${backend.name}) hata döndürdü: HTTP ${response.status} ${text}`);
      }

      send({ type: 'start', userMessageId: userMsgId, backend: backend.name });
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
      audit(db, ip, 'sohbet', `${conv.id.slice(0, 8)} ${profileId}${efor === 'yuksek' ? ' (efor yüksek)' : ''} → ${backend.name}${waitedMs > 1000 ? ` (kuyrukta ${Math.round(waitedMs / 1000)} sn)` : ''}${incomplete ? ` (yarım: ${failure})` : ''}`);

      if (failure && !ac.signal.aborted) send({ type: 'error', message: failure });
      send({ type: 'done', messageId: assistantId, title });
      raw.end();
    },
  );
}
