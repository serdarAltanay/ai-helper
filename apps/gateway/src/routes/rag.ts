import type { FastifyInstance, FastifyReply } from 'fastify';
import type { CollectionInput, RagSearchRequest } from '@yonga/protocol';
import type { Deps } from '../deps.ts';
import { audit } from '../audit.ts';
import { requireAdmin } from '../security.ts';
import { RagError } from '../rag.ts';

/** Bir doküman yüklemesinin en büyük boyu (başvuru kılavuzları 50–100 MB olabilir). */
const UPLOAD_LIMIT = 512 * 1024 * 1024;

function fail(reply: FastifyReply, err: unknown) {
  if (err instanceof RagError) return reply.code(err.status).send({ error: err.message });
  throw err;
}

export function ragRoutes(app: FastifyInstance, deps: Deps): void {
  const { db, rag } = deps;
  const guard = { preHandler: requireAdmin(db) };

  // Dosyalar ham gövde olarak yüklenir (ek bağımlılık gerektiren multipart yerine): ?name=<dosya adı>
  app.addContentTypeParser('application/octet-stream', { parseAs: 'buffer', bodyLimit: UPLOAD_LIMIT }, (_req, body, done) => done(null, body));

  // ------------------------------------------------------------ kullanıcı (izinli her IP)

  app.get('/api/collections', async () => rag.collections());

  app.post<{ Body: RagSearchRequest }>('/api/rag/search', async (req, reply) => {
    try {
      const res = await rag.search(req.body ?? { query: '' });
      audit(db, req.ctx.ip, 'rag.ara', `${(req.body?.collections ?? []).join(',') || 'tümü'}: ${(req.body?.query ?? '').slice(0, 120)} → ${res.hits.length}`);
      return res;
    } catch (err) {
      return fail(reply, err);
    }
  });

  // ------------------------------------------------------------ yönetim

  app.get('/api/admin/rag/status', guard, async () => rag.status());

  app.put<{ Body: { queryInstruction?: string } }>('/api/admin/rag/settings', guard, async (req) => {
    if (typeof req.body?.queryInstruction === 'string') {
      rag.queryInstruction = req.body.queryInstruction.slice(0, 1000);
      audit(db, req.ctx.ip, 'rag.ayar', 'sorgu talimatı değiştirildi');
    }
    return rag.status();
  });

  app.post<{ Body: CollectionInput }>('/api/admin/collections', guard, async (req, reply) => {
    try {
      const c = rag.createCollection(req.body ?? { id: '', name: '' });
      audit(db, req.ctx.ip, 'rag.koleksiyon.ekle', c.id);
      return reply.code(201).send(c);
    } catch (err) {
      return fail(reply, err);
    }
  });

  app.patch<{ Params: { id: string }; Body: Partial<CollectionInput> }>('/api/admin/collections/:id', guard, async (req, reply) => {
    try {
      return rag.updateCollection(req.params.id, req.body ?? {});
    } catch (err) {
      return fail(reply, err);
    }
  });

  app.delete<{ Params: { id: string } }>('/api/admin/collections/:id', guard, async (req, reply) => {
    try {
      rag.deleteCollection(req.params.id);
      audit(db, req.ctx.ip, 'rag.koleksiyon.sil', req.params.id);
      return { ok: true };
    } catch (err) {
      return fail(reply, err);
    }
  });

  app.post<{ Params: { id: string } }>('/api/admin/collections/:id/reembed', guard, async (req, reply) => {
    try {
      rag.reembed(req.params.id);
      audit(db, req.ctx.ip, 'rag.yeniden-vektor', req.params.id);
      return { ok: true };
    } catch (err) {
      return fail(reply, err);
    }
  });

  app.get<{ Params: { id: string } }>('/api/admin/collections/:id/documents', guard, async (req, reply) => {
    try {
      return rag.documents(req.params.id);
    } catch (err) {
      return fail(reply, err);
    }
  });

  app.post<{ Params: { id: string }; Querystring: { name?: string }; Body: Buffer }>(
    '/api/admin/collections/:id/documents',
    { ...guard, bodyLimit: UPLOAD_LIMIT },
    async (req, reply) => {
      if (!Buffer.isBuffer(req.body)) return reply.code(415).send({ error: 'Dosya içeriği application/octet-stream olarak gönderilmeli.' });
      try {
        const d = rag.addDocument(req.params.id, req.query.name ?? '', req.body);
        audit(db, req.ctx.ip, 'rag.yukle', `${req.params.id}/${d.name} (${d.sizeBytes} B)`);
        return reply.code(202).send(d);
      } catch (err) {
        return fail(reply, err);
      }
    },
  );

  app.delete<{ Params: { id: string } }>('/api/admin/documents/:id', guard, async (req, reply) => {
    try {
      const d = rag.deleteDocument(Number(req.params.id));
      audit(db, req.ctx.ip, 'rag.sil', `${d.collectionId}/${d.name}`);
      return { ok: true };
    } catch (err) {
      return fail(reply, err);
    }
  });

  app.post<{ Params: { id: string } }>('/api/admin/documents/:id/reindex', guard, async (req, reply) => {
    try {
      const d = rag.reindex(Number(req.params.id));
      audit(db, req.ctx.ip, 'rag.yeniden-isle', `${d.collectionId}/${d.name}`);
      return d;
    } catch (err) {
      return fail(reply, err);
    }
  });

  app.get<{ Params: { id: string }; Querystring: { offset?: string; limit?: string } }>('/api/admin/documents/:id/chunks', guard, async (req, reply) => {
    const id = Number(req.params.id);
    if (!rag.document(id)) return reply.code(404).send({ error: 'Doküman bulunamadı.' });
    const offset = Math.max(0, Number(req.query.offset ?? 0) || 0);
    const limit = Math.min(200, Math.max(1, Number(req.query.limit ?? 50) || 50));
    return rag.chunks(id, offset, limit);
  });
}
