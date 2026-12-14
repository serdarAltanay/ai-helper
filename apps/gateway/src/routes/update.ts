// İstemci güncellemesi: Gateway, kendisinin çalıştığı kurulum paketini yerel ağdaki geliştirici bilgisayarlarına
// sunar. İstemci ("yonga guncelle") imzayı kendi güvendiği anahtarla doğrular; Gateway'e körü körüne güvenmez.
//
//   GET /api/guncelleme              { surum, manifest (MANIFEST.json metni), imza }
//   GET /api/guncelleme/dosya?yol=…  manifestte listelenen tek bir dosya
//
// Geliştirme ortamında (paketten çalışmıyorken) 404 döner.
import { createReadStream, existsSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import type { FastifyInstance } from 'fastify';
import { isSafeRelPath, MANIFEST, SIGNATURE, type Manifest } from '@yonga/kurulum';

interface Loaded {
  surum: string;
  manifest: string;
  imza: string;
  files: Set<string>;
}

export function updateRoutes(app: FastifyInstance): void {
  const dir = process.env.YONGA_PAKET_DIZINI;
  let cached: Loaded | null = null;

  const load = (): Loaded | null => {
    if (!dir || !existsSync(path.join(dir, MANIFEST))) return null;
    if (!cached) {
      const manifest = readFileSync(path.join(dir, MANIFEST), 'utf8');
      const m = JSON.parse(manifest) as Manifest;
      cached = { surum: m.surum, manifest, imza: readFileSync(path.join(dir, SIGNATURE), 'utf8').trim(), files: new Set(Object.keys(m.dosyalar)) };
    }
    return cached;
  };

  app.get('/api/guncelleme', async (_req, reply) => {
    const c = load();
    if (!c) return reply.code(404).send({ error: 'Bu Gateway kurulum paketinden çalışmıyor (geliştirme ortamı); istemci güncellemesi sunulamaz.' });
    return { surum: c.surum, manifest: c.manifest, imza: c.imza };
  });

  app.get<{ Querystring: { yol?: string } }>('/api/guncelleme/dosya', async (req, reply) => {
    const c = load();
    const rel = req.query.yol ?? '';
    if (!c || !isSafeRelPath(rel) || !c.files.has(rel)) return reply.code(404).send({ error: 'Dosya pakette yok.' });
    const file = path.join(dir!, ...rel.split('/'));
    const size = statSync(file).size;
    reply.header('content-type', 'application/octet-stream').header('content-length', size).header('cache-control', 'no-store');
    return reply.send(createReadStream(file));
  });
}
