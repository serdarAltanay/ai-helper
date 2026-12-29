import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import type { ProfileId, V1Model } from '@yonga/protocol';
import type { Deps } from '../deps.ts';
import { audit } from '../audit.ts';
import { NoBackendError, type Upstream } from '../backends.ts';
import { eforBasligi, modelBasligi, oncelikBasligi, PROFIL_EFORU } from '../profil.ts';

type Mesaj = { content?: unknown };
type Parca = { type?: unknown };

const gorselMi = (p: Parca) => p?.type === 'image_url' || p?.type === 'input_image';

function gorselVar(messages: unknown): boolean {
  return Array.isArray(messages) && (messages as Mesaj[]).some((m) => Array.isArray(m?.content) && (m.content as Parca[]).some(gorselMi));
}

function gorselsiz(messages: Mesaj[]): Mesaj[] {
  return messages.map((m) =>
    Array.isArray(m?.content)
      ? { ...m, content: (m.content as Parca[]).map((p) => (gorselMi(p) ? { type: 'text', text: '[Görsel verilemedi: kurulu modellerin hiçbiri görsel okuyamıyor.]' } : p)) }
      : m,
  );
}

/**
 * OpenAI uyumlu uçlar (/v1). `yonga` CLI'si ve VS Code eklentileri (Continue vb.) buraya bağlanır.
 * İstekteki `model` alanı bir PROFİL adıdır (sohbet, ajan, hizli, derin, embedding, rerank); gerçek model adı
 * Gateway tarafından zincirdeki sunucuya göre yazılır. IP izin listesi burada da geçerlidir.
 *
 * İstek başlıkları:
 *   x-yonga-efor: yuksek          profilin "yüksek" ayarları (daha büyük düşünme bütçesi, max_tokens…)
 *   x-yonga-oncelik: arka-plan    sunucu doluysa etkileşimli isteklerin arkasında bekler (uzun işler)
 *   x-yonga-model: <sunucu adı>   elle model seçimi (GET /api/modeller): önce o sunucu, sonra profilin zinciri
 */
export function openaiRoutes(app: FastifyInstance, deps: Deps): void {
  const { db, registry } = deps;

  app.get('/v1/models', async () => {
    const data: V1Model[] = await Promise.all(
      registry.profiles().map(async (p) => ({
        id: p.id,
        object: 'model' as const,
        owned_by: 'yonga' as const,
        description: p.description,
        available: registry.isProfileAvailable(p.id),
        context_length: await registry.contextLength(p.id).catch(() => null),
        efor: PROFIL_EFORU[p.id] ?? null,
      })),
    );
    return { object: 'list', data };
  });

  async function proxy(
    req: FastifyRequest<{ Body: Record<string, unknown> }>,
    reply: FastifyReply,
    path: '/chat/completions' | '/embeddings' | '/rerank',
    fallbackProfile: ProfileId,
  ) {
    const body = req.body ?? {};
    const requested = typeof body.model === 'string' ? body.model : fallbackProfile;
    if (!registry.profileExists(requested)) {
      const valid = registry.profiles().map((p) => p.id).join(', ');
      return reply.code(404).send({ error: { message: `Bilinmeyen profil "${requested}". Geçerli: ${valid}`, type: 'invalid_request_error' } });
    }
    const ac = new AbortController();
    reply.raw.on('close', () => {
      if (!reply.raw.writableFinished) ac.abort(new Error('istemci ayrıldı'));
    });

    const yuksek = eforBasligi(req.headers['x-yonga-efor']) === 'yuksek';
    const oncelik = oncelikBasligi(req.headers['x-yonga-oncelik']);
    const secim = modelBasligi(req.headers['x-yonga-model']);
    let sunucu = secim && path === '/chat/completions' ? registry.secilenSunucu(secim) : null;
    if (secim && path === '/chat/completions' && !sunucu) {
      const gecerli = registry.secilebilirModeller().map((m) => m.ad).join(', ') || 'yok';
      return reply.code(400).send({ error: { message: `Seçilen model "${secim}" bulunamadı ya da devre dışı. Seçilebilenler: ${gecerli}`, type: 'invalid_request_error' } });
    }
    // Görsel içeren istek görseli okuyabilen modele gider; öyle bir model yoksa görselin yerine not konur.
    let gorselNotu = '';
    if (path === '/chat/completions' && gorselVar(body.messages)) {
      const g = await registry.gorselSunucusu(requested, sunucu);
      if (!g) {
        body.messages = gorselsiz(body.messages as Mesaj[]);
        gorselNotu = 'görsel verilmedi: destekleyen model yok';
      } else if (g.sunucu.id !== (sunucu ?? registry.candidates(requested)[0])?.id) {
        sunucu = g.sunucu;
        gorselNotu = 'görsel destekli modele yönlendirildi';
      }
    }
    let upstream: Upstream;
    try {
      const { istemciId, ad } = req.ctx.sahip;
      const tur = path !== '/chat/completions' ? 'dokuman' : oncelik === 'arka-plan' ? 'is' : req.headers['x-yonga-istemci'] ? 'ajan' : 'api';
      upstream = await registry.open(requested, path, body, ac.signal, { yuksek, oncelik, ...(sunucu ? { sunucu } : {}), kim: { tur, istemciId, ip: req.ctx.ip, ad } });
    } catch (err) {
      if (ac.signal.aborted) {
        // İstemci kuyrukta beklerken ayrıldı: yanıt verilecek kimse yok.
        reply.hijack();
        reply.raw.destroy();
        return;
      }
      const message = err instanceof NoBackendError ? err.message : (err as Error).message;
      audit(db, req.ctx.ip, 'api.hata', `${path} ${requested}: ${message}`);
      const code = err instanceof NoBackendError ? err.code : undefined;
      return reply.code(503).send({ error: { message, type: 'service_unavailable', ...(code ? { code } : {}) } });
    }
    const { backend, response, release, waitedMs } = upstream;
    const notes = [gorselNotu || (sunucu ? `seçilen ${sunucu.name}` : ''), yuksek ? 'efor yüksek' : '', oncelik === 'arka-plan' ? 'arka plan' : '', waitedMs > 1000 ? `kuyrukta ${Math.round(waitedMs / 1000)} sn` : '']
      .filter(Boolean)
      .join(', ');
    audit(db, req.ctx.ip, 'api', `${path} ${requested} → ${backend.name}${notes ? ` (${notes})` : ''}`);

    reply.hijack();
    const raw = reply.raw;
    const contentType = response.headers.get('content-type') ?? 'application/json';
    raw.writeHead(response.status, {
      'content-type': contentType,
      'cache-control': 'no-cache',
      'x-yonga-backend': backend.name,
      'x-yonga-bekleme-ms': String(waitedMs),
    });
    try {
      if (response.body) for await (const chunk of response.body) raw.write(chunk);
    } catch (err) {
      // Model sunucusu koptu ya da zaman aşımı: akıştaysa istemciye hata olayı yazılır ([DONE] gönderilmez).
      if (!ac.signal.aborted && contentType.includes('text/event-stream') && !raw.writableEnded) {
        const message = (err as Error).message || 'Model sunucusu bağlantısı koptu.';
        raw.write(`data: ${JSON.stringify({ error: { message, type: 'upstream_error' } })}\n\n`);
        audit(db, req.ctx.ip, 'api.hata', `${path} ${requested} → ${backend.name}: ${message}`);
      }
    } finally {
      release();
    }
    raw.end();
  }

  app.post<{ Body: Record<string, unknown> }>('/v1/chat/completions', (req, reply) => proxy(req, reply, '/chat/completions', 'ajan'));
  app.post<{ Body: Record<string, unknown> }>('/v1/embeddings', (req, reply) => proxy(req, reply, '/embeddings', 'embedding'));
  app.post<{ Body: Record<string, unknown> }>('/v1/rerank', (req, reply) => proxy(req, reply, '/rerank', 'rerank'));
}
